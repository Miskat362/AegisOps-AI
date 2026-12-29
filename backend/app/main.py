import asyncio
from contextlib import asynccontextmanager
from collections.abc import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.agents.llm_client import GroqLLMClient, LLMClient
from app.api.routes import LOCAL_ORIGINS, router
from app.config import Settings, get_settings
from app.db.database import get_connection, init_db
from app.db.seed import seed_demo_data
from app.engine.events import TicketEventBus
from app.engine.orchestrator import TicketOrchestrator
from app.rag.hybrid_retriever import HybridPolicyRetriever


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings: Settings = app.state.settings_override or get_settings()
    init_db(settings.db_path)
    with get_connection(settings.db_path) as conn:
        order_count = conn.execute("SELECT COUNT(*) FROM orders").fetchone()[0]
        if order_count == 0:
            seed_demo_data(conn)

    retriever = app.state.retriever_override
    if retriever is None:
        retriever = HybridPolicyRetriever(
            policies_dir=settings.policies_dir,
            qdrant_path=settings.qdrant_path,
            settings=settings,
        )
        retriever.initialize()

    llm_client: LLMClient = app.state.llm_client_override or GroqLLMClient(settings=settings)
    event_bus = TicketEventBus()
    orchestrator = TicketOrchestrator(
        db_path=settings.db_path,
        retriever=retriever,
        llm_client=llm_client,
        event_bus=event_bus,
        settings=settings,
    )
    app.state.settings = settings
    app.state.retriever = retriever
    app.state.llm_client = llm_client
    app.state.event_bus = event_bus
    app.state.orchestrator = orchestrator
    try:
        yield
    finally:
        tasks = list(app.state.tasks)
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)


def create_app(
    *,
    settings: Settings | None = None,
    retriever: object | None = None,
    llm_client: object | None = None,
) -> FastAPI:
    app = FastAPI(title="AegisOps AI", version="0.1.0", lifespan=lifespan)
    app.state.settings_override = settings
    app.state.retriever_override = retriever
    app.state.llm_client_override = llm_client
    app.state.tasks = set()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=LOCAL_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(router)
    return app


app = create_app()
