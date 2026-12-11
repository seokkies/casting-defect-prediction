"""dbt/target/manifest.json을 읽어 소스·모델 계보를 mermaid 그림으로 docs/dbt_lineage.md에 쓴다.

사용(pipeline 컨테이너, dbt docs generate 뒤): python scripts/dbt_lineage.py
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _label(node: dict) -> str:
    return f"{node['schema']}.{node['name']}"  # 실제로 만들어진 스키마 이름


def lineage(manifest: dict) -> list[str]:
    nodes = {**manifest["sources"], **{k: v for k, v in manifest["nodes"].items()
                                       if v["resource_type"] == "model"}}
    ids = {uid: f"n{i}" for i, uid in enumerate(sorted(nodes))}
    lines = ["flowchart LR"]
    lines += [f'  {ids[uid]}["{_label(nodes[uid])}"]' for uid in sorted(nodes)]
    for uid in sorted(nodes):
        for parent in nodes[uid].get("depends_on", {}).get("nodes", []):
            if parent in ids:
                lines.append(f"  {ids[parent]} --> {ids[uid]}")
    return lines


def main() -> int:
    manifest = json.loads((ROOT / "dbt/target/manifest.json").read_text(encoding="utf-8"))
    body = [
        "# dbt 모델 계보",
        "",
        "`scripts/dbt_lineage.py`가 `dbt/target/manifest.json`에서 만든다. 테스트는 넣지 않았다.",
        "",
        "```mermaid",
        *lineage(manifest),
        "```",
    ]
    out = ROOT / "docs/dbt_lineage.md"
    out.write_text("\n".join(body) + "\n", encoding="utf-8")
    print(out.relative_to(ROOT))
    return 0


if __name__ == "__main__":
    sys.exit(main())
