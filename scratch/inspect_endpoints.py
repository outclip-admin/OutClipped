import os
import sys
import json
from dotenv import load_dotenv

WORKSPACE_DIR = r"c:\\Users\\bange\\OneDrive\\Desktop\\coding\\outclipped\\emergent-2nd-take"
sys.path.insert(0, WORKSPACE_DIR)

load_dotenv("backend/.env")

from backend.server import supabase

def main():
    # Fetch user fcc54a595ed5 (Dhruv Bangera)
    user_id = "user_fcc54a595ed5"
    user_res = supabase.table("users").select("*").eq("user_id", user_id).single().execute()
    user = user_res.data
    print("=== USER RECORD IN DB ===")
    print(json.dumps(user, indent=2))
    
    # We will simulate calling the endpoints locally using FastAPI's TestClient
    from fastapi.testclient import TestClient
    from backend.server import app
    
    client = TestClient(app)
    
    # Let's create a session token for Dhruv if we want to call auth'd endpoints, 
    # or find his active session token.
    sess_res = supabase.table("sessions").select("session_token").eq("user_id", user_id).limit(1).execute()
    token = sess_res.data[0]["session_token"] if sess_res.data else "ZobNy4eH8-GxpGDh4F0HYltj15c4piEeYckNfh7Ee78"
    
    # Call dashboard
    headers = {"Authorization": f"Bearer {token}"}
    cookies = {"session_token": token}
    
    dash_resp = client.get("/api/dashboard", headers=headers, cookies=cookies)
    print("\n=== GET /api/dashboard RESPONSE ===")
    print(f"Status Code: {dash_resp.status_code}")
    print(json.dumps(dash_resp.json(), indent=2))
    
    # Call earnings
    earn_resp = client.get("/api/earnings", headers=headers, cookies=cookies)
    print("\n=== GET /api/earnings RESPONSE ===")
    print(f"Status Code: {earn_resp.status_code}")
    print(json.dumps(earn_resp.json(), indent=2))

if __name__ == "__main__":
    main()
