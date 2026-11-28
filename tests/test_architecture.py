"""Stdlib-only structural, import, and asset integrity tests."""

import ast
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKEND = ROOT / "backend"
FRONTEND_SRC = ROOT / "frontend" / "src"


IGNORED_DIRS = {"__pycache__", "venv", ".venv", "env", "node_modules"}


def _iter_python_files() -> list[Path]:
    return [
        p
        for base in (BACKEND, ROOT / "scripts", ROOT / "tests")
        for p in base.rglob("*.py")
        if not IGNORED_DIRS.intersection(p.parts)
    ]


class ArchitectureTests(unittest.TestCase):
    def test_expected_layers_exist(self) -> None:
        expected_dirs = [
            BACKEND / "core",
            BACKEND / "auth",
            BACKEND / "models",
            BACKEND / "routers",
            BACKEND / "services",
            BACKEND / "data",
            BACKEND / "templates" / "resume",
            ROOT / "scripts",
            ROOT / "tests",
            FRONTEND_SRC / "services",
        ]
        for directory in expected_dirs:
            self.assertTrue(directory.is_dir(), f"Missing directory: {directory}")

    def test_legacy_scripts_removed_from_backend(self) -> None:
        legacy_files = [
            BACKEND / "migrate_db.py",
            BACKEND / "migrate_sqlite_to_mongo.py",
            BACKEND / "old_models_sqlite.py",
        ]
        for path in legacy_files:
            self.assertFalse(path.exists(), f"Legacy script still in backend: {path}")

    def test_resume_templates_present(self) -> None:
        templates_dir = BACKEND / "templates" / "resume"
        for name in ("classic.html", "executive.html", "faang.html", "minimal.html"):
            self.assertTrue((templates_dir / name).is_file(), f"Missing template: {name}")

    def test_internal_python_imports_resolve(self) -> None:
        for py_file in _iter_python_files():
            tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
            for node in ast.walk(tree):
                module_name: str | None = None
                if isinstance(node, ast.ImportFrom) and node.module:
                    module_name = node.module
                elif isinstance(node, ast.Import):
                    for alias in node.names:
                        if alias.name.startswith(("backend.", "scripts.")):
                            module_name = alias.name
                if not module_name or not (
                    module_name in ("backend", "scripts")
                    or module_name.startswith(("backend.", "scripts."))
                ):
                    continue

                parts = module_name.split(".")
                mod_file = ROOT.joinpath(*parts).with_suffix(".py")
                pkg_init = ROOT.joinpath(*parts, "__init__.py")
                self.assertTrue(
                    mod_file.is_file() or pkg_init.is_file(),
                    f"Unresolved import '{module_name}' in {py_file.relative_to(ROOT)}",
                )

    def test_frontend_api_imports_updated(self) -> None:
        self.assertTrue((FRONTEND_SRC / "services" / "api.js").is_file())
        self.assertFalse((FRONTEND_SRC / "api.js").exists())

        old_import = re.compile(r"""from\s+['"]\.\.?/api['"]""")
        for js_file in list(FRONTEND_SRC.rglob("*.js")) + list(FRONTEND_SRC.rglob("*.jsx")):
            content = js_file.read_text(encoding="utf-8")
            self.assertIsNone(
                old_import.search(content),
                f"Stale '../api' import found in {js_file.relative_to(ROOT)}",
            )

    def test_env_examples_present(self) -> None:
        root_env = (ROOT / ".env.example").read_text(encoding="utf-8")
        self.assertIn("GEMINI_API_KEY=", root_env)
        self.assertIn("MONGODB_URI=", root_env)
        self.assertTrue((ROOT / "frontend" / ".env.example").is_file())


if __name__ == "__main__":
    unittest.main()
