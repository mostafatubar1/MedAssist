from contextlib import asynccontextmanager
from pathlib import Path

from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError, ResponseValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from backend.auth.router import router as auth_router
from backend.body_map.router import router as body_map_router
from backend.config import CORS_ORIGINS, JWT_EXPIRE_MINUTES, JWT_SECRET
from backend.dashboard.admin import router as admin_router
from backend.dashboard.router import router as dashboard_router
from backend.database import engine
from backend.eval.router import router as eval_router
from backend.forum.router import router as forum_router
from backend.patient_memory.notes import router as notes_router
from backend.patient_memory.router import router as patient_memory_router
from backend.rag_core.router import router as rag_core_router
from backend.security.router import router as security_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if len(JWT_SECRET.encode()) < 32 or JWT_EXPIRE_MINUTES <= 0:
        raise RuntimeError("Set a random JWT_SECRET of at least 32 bytes and a positive JWT_EXPIRE_MINUTES.")
    _app.state.schema_heads = ScriptDirectory(str(Path(__file__).with_name("alembic"))).get_heads()
    yield


app = FastAPI(
    title="MedAssist API",
    version="0.2.0",
    description="Educational questions, source references and authorized review.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Retry-After"],
)


@app.exception_handler(RequestValidationError)
async def request_validation_error(_request: Request, error: RequestValidationError) -> JSONResponse:
    # Pydantic includes rejected input by default. Keep secrets and question text out of error responses.
    detail = [
        {
            "loc": item["loc"][:1] if item["type"] == "extra_forbidden" else item["loc"],
            "type": item["type"],
            "msg": "Enter a valid email address." if item["loc"] == ("body", "email") else item["msg"],
        }
        for item in error.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": detail})


@app.exception_handler(ResponseValidationError)
async def response_validation_error(_request: Request, _error: ResponseValidationError) -> JSONResponse:
    return JSONResponse(status_code=500, content={"detail": "The service could not return a valid response."})


@app.get("/health", tags=["system"])
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/ready", tags=["system"])
def readiness() -> dict[str, str]:
    try:
        with engine.connect() as connection:
            heads = MigrationContext.configure(connection).get_current_heads()
    except SQLAlchemyError as exc:
        raise HTTPException(503, "The database could not be reached.") from exc
    if set(heads) != set(app.state.schema_heads):
        raise HTTPException(503, "Apply the MedAssist database migrations.")
    return {"status": "ready"}


app.include_router(auth_router)
app.include_router(rag_core_router)
app.include_router(body_map_router)
app.include_router(patient_memory_router)
app.include_router(notes_router)
app.include_router(security_router)
app.include_router(dashboard_router)
app.include_router(admin_router)
app.include_router(eval_router)
app.include_router(forum_router)
