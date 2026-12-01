"""Модель вероятности возврата: придёт ли пациент сам в ближайшие 90 дней.

Схема честной проверки (по плану offers/AGENTS.md, шаг 5):
- срез «обучение» 01.04.2026: признаки — по визитам до среза, метка — визит в следующие 90 дней.
  Всё это внутри первых 9 месяцев архива (10.2025–06.2026);
- срез «проверка» 01.07.2026: метка — визит в последние 3 месяца (07–09.2026), модель их не видела;
- для очереди модель переобучается на срезе 01.07.2026 и считает вероятность на дату отчёта.

Запуск отчёта: python -m offers.model  (печатает качество и пишет offers/MODEL.md)
"""
from __future__ import annotations

from datetime import date, timedelta

import numpy as np
import pandas as pd

HORIZON = 90
CATEGORIES = ["Терапия", "Гигиена", "Хирургия", "Имплантация", "Ортопедия", "Ортодонтия",
              "Детская", "Диагностика", "Консультация"]
FEATURES = ["recency", "tenure", "n_visits", "n_paid_visits", "visits_90d", "revenue_log", "avg_check_log",
            "n_categories", "last_visit_paid"] + [f"cat_{c}" for c in CATEGORIES]
FEATURE_RU = {
    "recency": "дней с последнего визита", "tenure": "дней с первого визита", "n_visits": "визитов всего",
    "n_paid_visits": "платных визитов", "visits_90d": "визитов за последние 90 дней",
    "revenue_log": "выручка (лог)", "avg_check_log": "средний чек (лог)", "n_categories": "разных категорий лечения",
    "last_visit_paid": "последний визит был платным",
    **{f"cat_{c}": f"было: {c.lower()}" for c in CATEGORIES},
}


def snapshot(visits: pd.DataFrame, items: pd.DataFrame, cut: date, with_label: bool = True) -> pd.DataFrame:
    """Признаки на дату cut — только по визитам ДО cut; метка — визит в [cut, cut + 90 дней)."""
    v = visits.assign(visit_date=pd.to_datetime(visits["visit_date"]).dt.date)
    if "total_sum" not in v:  # сумма визита из услуг, если в таблице визитов её нет
        v["total_sum"] = v["visit_id"].map(items.groupby("visit_id")["sum"].sum()).fillna(0)
    past = v[v["visit_date"] < cut]
    if past.empty:
        return pd.DataFrame(columns=["patient_id"] + FEATURES + (["label"] if with_label else []))
    paid = past[past["total_sum"].fillna(0) > 0]
    g = past.groupby("patient_id")
    df = pd.DataFrame({
        "last": g["visit_date"].max(),
        "first": g["visit_date"].min(),
        "n_visits": g.size(),
        "visits_90d": past[past["visit_date"] >= cut - timedelta(days=HORIZON)].groupby("patient_id").size(),
        "n_paid_visits": paid.groupby("patient_id").size(),
        "revenue": paid.groupby("patient_id")["total_sum"].sum(),
    }).fillna({"visits_90d": 0, "n_paid_visits": 0, "revenue": 0})
    df["recency"] = [(cut - d).days for d in df["last"]]
    df["tenure"] = [(cut - d).days for d in df["first"]]
    df["revenue_log"] = np.log1p(df["revenue"])
    df["avg_check_log"] = np.log1p(df["revenue"] / df["n_paid_visits"].replace(0, np.nan)).fillna(0)
    last_rows = past.sort_values("visit_date").groupby("patient_id").tail(1).set_index("patient_id")
    df["last_visit_paid"] = (last_rows["total_sum"].fillna(0) > 0).astype(int).reindex(df.index).fillna(0)

    it = items[items["visit_id"].isin(past["visit_id"])]
    it = it.merge(past[["visit_id", "patient_id"]], on="visit_id")
    cats = pd.crosstab(it["patient_id"], it["category"]).clip(upper=1)
    for c in CATEGORIES:
        df[f"cat_{c}"] = cats[c].reindex(df.index).fillna(0) if c in cats else 0
    df["n_categories"] = df[[f"cat_{c}" for c in CATEGORIES]].sum(axis=1)

    if with_label:
        future = v[(v["visit_date"] >= cut) & (v["visit_date"] < cut + timedelta(days=HORIZON))]
        df["label"] = df.index.isin(future["patient_id"]).astype(int)
    df = df.reset_index().rename(columns={"index": "patient_id"})
    return df[["patient_id"] + FEATURES + (["label"] if with_label else [])]


def make_logreg():
    """Модель для работы: логистическая регрессия (объяснимая)."""
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler
    return make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000, C=0.5))


def make_models():
    """Обе модели — только для отчёта (python -m offers.model). Бустинг грузится долго (~1,5 с),
    поэтому сборка очереди его не импортирует."""
    from sklearn.ensemble import GradientBoostingClassifier
    return {
        "Логистическая регрессия": make_logreg(),
        "Градиентный бустинг": GradientBoostingClassifier(n_estimators=150, max_depth=3, learning_rate=0.05,
                                                          subsample=0.8, random_state=29),
    }


def top_share_lift(y: np.ndarray, p: np.ndarray, share: float = 0.2) -> tuple[float, float]:
    """Доля вернувшихся среди топ-20% по вероятности и во сколько раз это больше средней доли."""
    k = max(1, int(len(p) * share))
    top = y[np.argsort(-p)[:k]]
    return float(top.mean()), float(top.mean() / y.mean()) if y.mean() else 0.0


def evaluate(visits: pd.DataFrame, items: pd.DataFrame, train_cut: date, test_cut: date) -> dict:
    """Обучение на train_cut, проверка на test_cut. Сравнение с ориентиром «чем недавнее визит, тем вероятнее»."""
    from sklearn.metrics import brier_score_loss, roc_auc_score

    train, test = snapshot(visits, items, train_cut), snapshot(visits, items, test_cut)
    y_tr, y_te = train["label"].to_numpy(), test["label"].to_numpy()
    result = {"train_cut": train_cut, "test_cut": test_cut, "n_train": len(train), "n_test": len(test),
              "base_rate_train": float(y_tr.mean()), "base_rate_test": float(y_te.mean()), "models": {}}
    baseline = -test["recency"].to_numpy(dtype=float)
    result["models"]["Ориентир: давность визита"] = {
        "auc": float(roc_auc_score(y_te, baseline)), "brier": None,
        "top20": top_share_lift(y_te, baseline)}
    for name, model in make_models().items():
        model.fit(train[FEATURES], y_tr)
        p = model.predict_proba(test[FEATURES])[:, 1]
        result["models"][name] = {"auc": float(roc_auc_score(y_te, p)), "brier": float(brier_score_loss(y_te, p)),
                                  "top20": top_share_lift(y_te, p), "model": model}
    return result


def fit_and_score(visits: pd.DataFrame, items: pd.DataFrame, as_of: date, train_cut: date | None = None) -> pd.Series:
    """Вероятность возврата на дату as_of. Модель обучается на срезе за 90 дней до as_of
    (чтобы метка целиком лежала внутри данных). Мало данных или один класс — пустой результат."""
    train_cut = train_cut or as_of + timedelta(days=1) - timedelta(days=HORIZON)
    train = snapshot(visits, items, train_cut)
    if len(train) < 50 or train["label"].nunique() < 2:
        return pd.Series(dtype=float, name="p_return")
    model = make_logreg()
    model.fit(train[FEATURES], train["label"])
    now = snapshot(visits, items, as_of + timedelta(days=1), with_label=False)
    return pd.Series(model.predict_proba(now[FEATURES])[:, 1], index=now["patient_id"], name="p_return")


def return_multiplier(p: pd.Series) -> pd.Series:
    """Поправка к приоритету по месту в очереди: 0.5 + доля очереди, которую пациент обгоняет по вероятности.
    Самый вероятный — ×1.5, наименее вероятный — ×0.5, средняя поправка ровно 1, поэтому базовые
    допущения p_response из triggers.yaml не смещаются. По рангу, а не по отношению к среднему:
    распределение вероятностей перекошено, и обрезка сдвигала бы среднюю поправку."""
    if len(p) < 2:
        return pd.Series(1.0, index=p.index)
    return 0.5 + (p.rank(method="average") - 1) / (len(p) - 1)


def coefficients(model) -> pd.Series:
    lr = model[-1]
    return pd.Series(lr.coef_[0], index=FEATURES).sort_values(key=abs, ascending=False)


def main() -> None:
    import os
    from sqlalchemy import create_engine

    con = create_engine(os.environ.get("DATABASE_URL", "sqlite:///data/ilfa.db"))
    visits = pd.read_sql("SELECT visit_id, patient_id, visit_date, total_sum FROM visits", con)
    items = pd.read_sql('SELECT visit_id, category, "sum" FROM visit_items', con)
    print(report(visits, items))


def report(visits: pd.DataFrame, items: pd.DataFrame,
           train_cut: date = date(2026, 4, 1), test_cut: date = date(2026, 7, 1)) -> str:
    r = evaluate(visits, items, train_cut, test_cut)
    lines = [
        f"Обучение: срез {train_cut:%d.%m.%Y}, пациентов {r['n_train']}, вернулись за 90 дней {r['base_rate_train']:.0%}",
        f"Проверка: срез {test_cut:%d.%m.%Y}, пациентов {r['n_test']}, вернулись за 90 дней {r['base_rate_test']:.0%}",
        "",
        "| Модель | ROC AUC | Brier | Доля вернувшихся в топ-20% | Во сколько раз выше средней |",
        "|---|---|---|---|---|",
    ]
    for name, m in r["models"].items():
        share, lift = m["top20"]
        brier = f"{m['brier']:.3f}" if m["brier"] is not None else "—"
        lines.append(f"| {name} | {m['auc']:.3f} | {brier} | {share:.0%} | ×{lift:.1f} |")
    coef = coefficients(r["models"]["Логистическая регрессия"]["model"])
    lines += ["", "Самые сильные признаки (логистическая регрессия, стандартизованные коэффициенты):", ""]
    lines += [f"- {FEATURE_RU[k]}: {'+' if v > 0 else '−'}{abs(v):.2f}" for k, v in coef.head(6).items()]
    return "\n".join(lines)


if __name__ == "__main__":
    main()
