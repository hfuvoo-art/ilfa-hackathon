"""Проверки доступа к API после переноса интерфейса в браузер."""
import os
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.api.main import app


class AuthTest(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, {
            "APP_PASSWORD": "",
            "APP_PASSWORD_RUKOVODITEL": "test-manager",
            "APP_PASSWORD_MARKETOLOG": "test-marketing",
            "APP_PASSWORD_VRACH": "test-doctor",
        })
        env.start()
        self.addCleanup(env.stop)
        self.client = TestClient(app, base_url="https://testserver")
        self.addCleanup(self.client.close)

    def login(self, role, password):
        return self.client.post("/auth/login", json={"login": role, "password": password})

    def test_data_requires_session_and_cookie_is_http_only(self):
        self.assertEqual(self.client.get("/health").status_code, 200)
        self.assertEqual(self.client.get("/calls").status_code, 401)
        self.assertEqual(self.login("vrach", "wrong-password").status_code, 401)

        response = self.login("vrach", "test-doctor")
        self.assertEqual(response.status_code, 200)
        self.assertIn("HttpOnly", response.headers["set-cookie"])
        self.assertIn("Secure", response.headers["set-cookie"])
        self.assertEqual(self.client.get("/auth/session").json()["role"], "vrach")

    def test_doctor_cannot_access_queue_or_modify_contacts(self):
        self.login("vrach", "test-doctor")
        self.assertEqual(self.client.get("/calls").status_code, 403)
        result = self.client.post("/contacts", json={"patient_id": "demo", "result": "booked"})
        self.assertEqual(result.status_code, 403)

    def test_marketing_cannot_write_visits_and_logout_closes_session(self):
        self.login("marketolog", "test-marketing")
        self.assertEqual(self.client.get("/visit-form").status_code, 403)
        self.assertEqual(self.client.post("/upload").status_code, 403)
        self.assertEqual(self.client.post("/auth/logout").status_code, 200)
        self.assertEqual(self.client.get("/calls").status_code, 401)

    def test_cross_origin_request_is_refused(self):
        payload = {"login": "rukovoditel", "password": "test-manager"}
        response = self.client.post("/auth/login", headers={"Origin": "https://elsewhere.example"}, json=payload)
        self.assertEqual(response.status_code, 403)

    def test_local_mode_and_legacy_password(self):
        with patch.dict(os.environ, {name: "" for name in (
            "APP_PASSWORD_RUKOVODITEL", "APP_PASSWORD_MARKETOLOG", "APP_PASSWORD_VRACH",
        )}):
            self.assertEqual(self.client.get("/auth/session").json()["role"], "rukovoditel")
            with patch.dict(os.environ, {"APP_PASSWORD": "test-legacy"}):
                self.assertEqual(self.client.get("/calls").status_code, 401)
                self.assertEqual(self.login("rukovoditel", "test-legacy").status_code, 200)
