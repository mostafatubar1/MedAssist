"""Run the private worker on loopback only."""

import uvicorn

if __name__ == "__main__":
    uvicorn.run("ai.worker:app", host="127.0.0.1", port=8010, workers=1, access_log=False)
