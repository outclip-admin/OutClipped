import os
import requests
from dotenv import load_dotenv

load_dotenv('backend/.env')
url = os.environ["SUPABASE_URL"]
key = os.environ["SUPABASE_SERVICE_KEY"]

headers = {
    "apikey": key,
    "Authorization": f"Bearer {key}"
}

# Use SQL RPC or information_schema query if we can
# Actually, since REST only exposes public tables in schema cache:
r = requests.get(f"{url}/rest/v1/", headers=headers)
if r.status_code == 200:
    spec = r.json()
    definitions = spec.get("definitions", {})
    print("Definitions keys:")
    print(list(definitions.keys()))
else:
    print("Failed:", r.status_code)
