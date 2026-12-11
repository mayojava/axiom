from app.tools.files import list_dir, read_file, write_file
from app.tools.web import web_search, read_page
from app.tools.scores import live_scores, LEAGUES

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

TOOLS = {f.__name__: f for f in [list_dir, read_file, write_file, web_search, read_page, live_scores]}

# descriptions ( sent to the MODEL so it knows what exists)
TOOL_SPEC = [
    tool_spec('list_dir', 'List files in a workspace folder', {'path': 'Folder, relative to the workspace'}, []),
    tool_spec('read_file', 'Read a text file from the workspace.', {'path': 'File path, relative to the workspace'}, ['path']),
    tool_spec('write_file', 'Create or overwrite a text file in the workspace', {'path': "file path", 'content': 'Full file text'}, ['path', 'content']),
    tool_spec('web_search', 'Search the web. Returns titles, URL and short snippets', {'query': 'Search query'}, ['query']),
    tool_spec('read_page', 'Read the full text of a page. Use after web_search when snippet aren\'nt enough', {'url': 'A URL from web_search results'}, ['url']),
    {
        'type': 'function', 
        'function': {
            'name': 'live_scores',
            'description': 'Live and today\'s football scores for a league.',
            'parameters': {
                'type': 'object',
                'properties': {'league': {'type': 'string', 'enum': list(LEAGUES)}},
                'required': ['league']
            }
        }
    }
]