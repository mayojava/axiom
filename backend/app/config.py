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

# --- long-term memory: facts about the user, shared by every session ---
MEMORY_FILE = SESSIONS_DIR.parent / 'memory.json'
MAX_MEMORIES = 100      # oldest facts drop off past this, so the prompt stays small

# --- pictures the user attaches to a message (app/pictures.py) ---
UPLOADS_DIR = "uploads"   # a folder inside the workspace, so the agent's tools can use them too
MAX_PICTURES = 4          # in one message
MAX_PICTURE_MB = 20       # each; the model server's own limit is 50 MB

# --- agent limits ---
MAX_STEPS = 20          # tool rounds per user message
MAX_RESULT_CHARS = 8000  # longest tool result sent back to the model

# --- other servers ---
IMAGE_URL = os.environ.get("IMAGE_URL", "http://localhost:8001")
VOICE_URL = os.environ.get("VOICE_URL", "http://localhost:8002").rstrip("/")
VOICE_TOKEN = os.environ.get("VOICE_TOKEN", "")   # must match VOICE_TOKEN on the voice laptop
VOICE_TIMEOUT = 600                               # seconds: long recordings take a while
VOICE_MAX_MB = 100                                # largest audio upload accepted
FRONTEND_URL = os.environ.get("FRONTEND_URL", "http://localhost:5173")
HEALTH_TIMEOUT = 2.0   # seconds before a server counts as down

# --- approvals ---
# Tools that need a yes from you first. Set in .env as a comma-separated list, e.g.
#   APPROVAL_TOOLS=write_file,run_python      (ask for both)
#   APPROVAL_TOOLS=                           (never ask)
APPROVAL_TOOLS = {name.strip() for name in os.environ.get("APPROVAL_TOOLS", "write_file").split(",")
                  if name.strip()}
APPROVAL_TIMEOUT = 300                          # seconds to wait before treating it as "no"