import os
import sys
from pathlib import Path
from dotenv import load_dotenv

WORKSPACE_DIR = Path(__file__).parent.parent
sys.path.insert(0, str(WORKSPACE_DIR))

# Force environment to test
os.environ["TESTING"] = "true"
os.environ["ENV"] = "test"

# Load env file
test_env = WORKSPACE_DIR / "backend" / ".env.test"
if test_env.exists():
    load_dotenv(test_env, override=False)
else:
    dev_env = WORKSPACE_DIR / "backend" / ".env"
    load_dotenv(dev_env, override=False)
