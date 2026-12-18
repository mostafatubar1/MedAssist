"""Write the private worker schema without starting a listener."""

import json
from pathlib import Path

from ai.worker import private_openapi

Path(__file__).with_name("openapi.json").write_text(json.dumps(private_openapi(), indent=2) + "\n", encoding="utf-8")
