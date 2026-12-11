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

# --- agent limits ---
MAX_STEPS = 20          # tool rounds per user message
MAX_RESULT_CHARS = 8000  # longest tool result sent back to the model