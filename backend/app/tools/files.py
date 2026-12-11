from app.config import WORKSPACE

def safe_path(p):
    """Turn a relative path into one inside WORKSPACE, or refuse."""
    full = (WORKSPACE / p).resolve()
    if full != WORKSPACE and WORKSPACE not in full.parents:
        raise ValueError(f'{p} is outside the workspace')
    return full

def list_dir(path='.'):
    items = sorted(safe_path(path).iterdir())
    names = [x.name + ('/' if x.is_dir() else '') for x in items]
    return '\n'.join(names) or '(empty)'

def read_file(path):
    return safe_path(path).read_text()

def write_file(path, content):
    # Approval moved out for now, the UI will ask in Phase 3
    target = safe_path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content)
    return f'Wrote {path} ({len(content)}) chars'