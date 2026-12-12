from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import FRONTEND_URL
from app.health import check_all

app = FastAPI(title="Axiom API", version="0.1.0")

# Browsers block requests from one address (the React app on :5173)
# to another (this API on :8080) unless the API allows it. This allows it.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[FRONTEND_URL],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get('/')
def root():
    return {'name': 'Axiom API', 'version': app.version}

@app.get('/health')
async def health():
    return await check_all()