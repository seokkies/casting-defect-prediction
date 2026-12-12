"""기준선(docs/problem_definition.md 4절). 모두 fit(X, y) 뒤 score(X)로 불량 점수(클수록 불량)를 낸다.

결측 대치·표준화·PCA는 넘겨받은 학습 행으로만 적합한다(누수 방지).
"""

import numpy as np
from sklearn.decomposition import PCA
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier

SEED = 20261209
TREE_DEPTHS = [3, 4, 6, 8, 12]  # B2 깊이는 학습 구간 TimeSeriesSplit 평균 PR-AUC로 고른다
PCA_VAR = 0.90  # B3: 양품 분산의 90%를 설명하는 주성분 수


class B1Logistic:
    def fit(self, X, y):
        self.m = make_pipeline(
            SimpleImputer(strategy="median"), StandardScaler(),
            LogisticRegression(class_weight="balanced", max_iter=2000),
        ).fit(X, y)
        return self

    def score(self, X):
        return self.m.predict_proba(X)[:, 1]


class B2Tree:
    def __init__(self, max_depth=None):
        self.max_depth = max_depth

    def fit(self, X, y):
        # scikit-learn 1.3부터 의사결정나무가 NaN을 직접 받는다
        self.m = DecisionTreeClassifier(max_depth=self.max_depth, class_weight="balanced", random_state=SEED).fit(X, y)
        return self

    def score(self, X):
        return self.m.predict_proba(X)[:, 1]


class B3PCA:
    """학습 행 중 양품으로 대치·표준화·PCA를 적합하고 재구성 오차 제곱합을 점수로 쓴다."""

    def fit(self, X, y):
        good = X[np.asarray(y) == 0]
        self.prep = make_pipeline(SimpleImputer(strategy="median"), StandardScaler()).fit(good)
        self.pca = PCA(n_components=PCA_VAR, random_state=SEED).fit(self.prep.transform(good))
        return self

    def score(self, X):
        z = self.prep.transform(X)
        rec = self.pca.inverse_transform(self.pca.transform(z))
        return ((z - rec) ** 2).sum(axis=1)


def pick_tree_depth(X, y, folds) -> tuple[int, dict]:
    res = {}
    for d in TREE_DEPTHS:
        res[d] = float(np.mean([
            average_precision_score(y[te], B2Tree(d).fit(X[tr], y[tr]).score(X[te])) for tr, te in folds
        ]))
    return max(res, key=res.get), res


def make(name: str, tree_depth: int | None = None):
    return {"B1": B1Logistic, "B3": B3PCA}[name]() if name != "B2" else B2Tree(tree_depth)
