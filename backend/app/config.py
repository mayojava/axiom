import os
import pathlib
from dotenv import load_dotenv

load_dotenv()

# --- model server (oMLX) ---
OMLX_URL = os.environ.get('OMLX_URL', 'http://127.0.0.1:8000/v1')
OMLX_API_KEY = os.environ['OMLX_API_KEY']
MODEL = os.environ['MODEL']


# --- server ---
TAVILY_API_KEY = os.environ['TAVILY_API_KEY']
SEARCH_BACKEND = os.environ.get('SEARCH_BACKEND', 'free') # "free" or "tavily"

# --- workspace: axiom/workspace, next to backend/ ---
# __file__ = axiom/backend/app/config.py → go up three levels to axiom/
WORKSPACE = (pathlib.Path(__file__).parent.parent.parent / 'workspace').resolve()
WORKSPACE.mkdir(exist_ok=True)

# --- saved conversations: axiom/data/sessions (outside the workspace, so the agent can't edit them) ---
SESSIONS_DIR = (pathlib.Path(__file__).parent.parent.parent / 'data' / 'sessions').resolve()
SESSIONS_DIR.mkdir(parents=True, exist_ok=True)

# --- agent limits ---
MAX_STEPS = 20          # tool rounds per user message
MAX_RESULT_CHARS = 8000  # longest tool result sent back to the model

# --- other servers ---
IMAGE_URL = os.environ.get("IMAGE_URL", "http://localhost:8001")
VOICE_URL = os.environ.get("VOICE_URL", "http://localhost:8002")
FRONTEND_URL = os.environ.get("FRONTEND_URL", "http://localhost:5173")
HEALTH_TIMEOUT = 2.0   # seconds before a server counts as down

# --- approvals ---
APPROVAL_TOOLS = {"run_python", "write_file"}  # tools that need a yes from you first
APPROVAL_TIMEOUT = 300                          # seconds to wait before treating it as "no"