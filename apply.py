"""Apply the Your Code overlay to a clean checkout of the supported upstream."""
from pathlib import Path
import shutil
import subprocess
import sys

BASE = "54edf6af83e72fefa86c2977afdd762b9075101c"
ROOT = Path(__file__).resolve().parent


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python apply.py PATH_TO_CLEAN_CHECKOUT")
    target = Path(sys.argv[1]).resolve()

    def git(*args):
        return subprocess.check_output(["git", "-C", str(target), *args]).strip()

    if Path(git("rev-parse", "--show-toplevel").decode()).resolve() != target:
        raise SystemExit("Choose the root directory of the upstream checkout.")
    if git("rev-parse", "HEAD").decode() != BASE or git("status", "--porcelain"):
        raise SystemExit(f"Expected a clean checkout at {BASE}")
    patch = str(ROOT / "integration.patch")
    git("apply", "--check", patch)
    git("apply", patch)
    shutil.copytree(ROOT / "apps", target / "apps", dirs_exist_ok=True)
    print("Your Code applied. Build the web app in apps/web.")


if __name__ == "__main__":
    main()
