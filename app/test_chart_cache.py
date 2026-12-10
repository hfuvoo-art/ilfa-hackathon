"""Проверки повторного чтения графиков и смены версии базы."""
import unittest
from unittest.mock import patch

from app import repository as repo
from app.api import main


class ChartCacheTest(unittest.TestCase):
    def test_rebuild_after_write(self):
        with patch.object(repo, "_cache", {"version": None}), patch.object(repo, "_version", return_value=(1,)), \
                patch.object(repo, "source", return_value="db"), \
                patch.object(main, "_chart_payload", side_effect=[{"segments": 1}, {"segments": 2}]) as build:
            self.assertEqual(main.charts(), {"segments": 1})
            self.assertEqual(main.charts(), {"segments": 1})
            repo.invalidate()
            self.assertEqual(main.charts(), {"segments": 2})
            self.assertEqual(build.call_count, 2)

    def test_write_during_calculation_keeps_new_cache_clean(self):
        def changed():
            repo.invalidate()
            repo._fresh()
            return "old"

        with patch.object(repo, "_cache", {"version": None}), patch.object(repo, "_version", return_value=(1,)):
            self.assertEqual(repo.memo("charts", changed), "old")
            self.assertEqual(repo.memo("charts", lambda: "new"), "new")
