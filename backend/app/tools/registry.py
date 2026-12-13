from app.tools.files import list_dir, read_file, write_file
from app.tools.web import web_search, read_page
from app.tools.scores import live_scores, LEAGUES
from app.tools.images import generate_image
from app.tools.python_runner import run_python

def tool_spec(name, description, params, required):
    """Build a tool description where every parameter is a string"""
    return {
        'type': 'function',
        'function': {
            'name': name,
            'description': description,
            'parameters': {
                'type': 'object',
                'properties': {k: {"type": "string", "description": v}
                           for k, v in params.items()},
                'required': required
            }
        }
    }

TOOLS = {f.__name__: f for f in [list_dir, read_file, write_file, web_search, read_page, live_scores, generate_image, run_python]}

# descriptions ( sent to the MODEL so it knows what exists)
TOOL_SPEC = [
    tool_spec('list_dir', 'List files in a workspace folder', {'path': 'Folder, relative to the workspace'}, []),
    tool_spec('read_file', 'Read a text file from the workspace.', {'path': 'File path, relative to the workspace'}, ['path']),
    tool_spec('write_file', 'Create or overwrite a text file in the workspace', {'path': "file path", 'content': 'Full file text'}, ['path', 'content']),
    tool_spec('web_search', 'Search the web. Returns titles, URL and short snippets', {'query': 'Search query'}, ['query']),
    tool_spec('read_page', 'Read the full text of a page. Use after web_search when snippet aren\'nt enough', {'url': 'A URL from web_search results'}, ['url']),
    tool_spec('run_python',
              'Run a short Python 3 script and get back what it prints. Use it for calculations, unit conversions, and analysing CSV or JSON files in the workspace. numpy, pandas and matplotlib are installed. The working folder is the workspace. Always print() results. '
              "To make a chart, save it with plt.savefig('name.png'). Time limit: 60 seconds.",
              {"code": "The complete Python script to run"},
              ["code"]),
    {
        'type': 'function', 
        'function': {
            'name': 'live_scores',
            'description': 'Football live scores, fixtures, and completed results for a league and date. For yesterday or past results, pass date explicitly.',
            'parameters': {
                'type': 'object',
                'properties': {
                    'league': {'type': 'string', 'enum': list(LEAGUES)},
                    'date': {'type': 'string', 'description': "YYYY-MM-DD, YYYYMMDD, 'today', or 'yesterday'. Defaults to today in the server's local timezone."},
                },
                'required': ['league']
            }
        }
    },
        {"type": "function", 
         "function": {
            "name": "generate_image",
            "description": (
                "Create a NEW image from a text prompt, or EDIT/COMBINE existing workspace "
                "images by listing them in references. With references, refer to them in the "
                "prompt by position: 'image 1', 'image 2' (the order you list them). "
                "Only use references when the user asks to change or combine existing images. "
                "Takes 1-3 minutes."),
            "parameters": {
                "type": "object",
                "properties": {
                    "prompt": {"type": "string",
                           "description": "New image: a detailed description. "
                                          "Edit: the change to make, and what to keep."},
                    "width": {"type": "integer", "minimum": 256, "maximum": 4096,
                          "description": "Default 1024. Ignored when references are given."},
                    "height": {"type": "integer", "minimum": 256, "maximum": 4096,
                           "description": "Default 1024. Ignored when references are given."},
                    "references": {"type": "array", "items": {"type": "string"},
                               "maxItems": 4,
                               "description": "Workspace image filenames, in order: "
                                              "first = 'image 1', second = 'image 2'."},
                },
            "required": ["prompt"],
        },
    }},
]
