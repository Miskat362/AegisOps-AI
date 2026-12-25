import asyncio
from collections import defaultdict
from collections.abc import AsyncIterator


class TicketEventBus:
    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[dict]]] = defaultdict(set)

    def publish(self, ticket_id: str, event: dict) -> None:
        normalized = {
            "type": event["type"],
            "ticket_id": ticket_id,
            "data": event.get("data", {}),
        }
        for queue in list(self._subscribers.get(ticket_id, ())):
            queue.put_nowait(normalized)

    async def subscribe(self, ticket_id: str) -> AsyncIterator[dict]:
        queue: asyncio.Queue[dict] = asyncio.Queue()
        self._subscribers[ticket_id].add(queue)
        try:
            while True:
                yield await queue.get()
        finally:
            subscribers = self._subscribers.get(ticket_id)
            if subscribers is not None:
                subscribers.discard(queue)
                if not subscribers:
                    self._subscribers.pop(ticket_id, None)
