import sys
import os
import pytest

# Add backend directory to path so we can import server
backend_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend"))
sys.path.insert(0, backend_path)

# Mock environment variables required by server.py on import
os.environ["SUPABASE_URL"] = "https://mock.supabase.co"
os.environ["SUPABASE_SERVICE_KEY"] = "mock_secret"

from server import get_retention_multiplier, get_engagement_multiplier, calculate_ocv

def test_retention_multipliers():
    # Boundary: <25% = 0.70
    assert get_retention_multiplier(24.9) == 0.70
    
    # Boundary: 25-39% = 0.85
    assert get_retention_multiplier(25.0) == 0.85
    assert get_retention_multiplier(39.0) == 0.85
    
    # Boundary: 40-54% = 1.00
    assert get_retention_multiplier(40.0) == 1.00
    assert get_retention_multiplier(54.0) == 1.00
    
    # Boundary: 55-69% = 1.15
    assert get_retention_multiplier(55.0) == 1.15
    assert get_retention_multiplier(69.0) == 1.15
    
    # Boundary: 70-84% = 1.30
    assert get_retention_multiplier(70.0) == 1.30
    assert get_retention_multiplier(84.0) == 1.30
    
    # Boundary: 85%+ = 1.50
    assert get_retention_multiplier(85.0) == 1.50
    assert get_retention_multiplier(90.0) == 1.50

def test_engagement_multipliers():
    # Boundary: <0.5% = 0.80
    assert get_engagement_multiplier(0.49) == 0.80
    
    # Boundary: 0.5-1% = 1.00
    assert get_engagement_multiplier(0.5) == 1.00
    assert get_engagement_multiplier(0.99) == 1.00
    
    # Boundary: 1-2% = 1.15
    assert get_engagement_multiplier(1.0) == 1.15
    assert get_engagement_multiplier(1.99) == 1.15
    
    # Boundary: 2-4% = 1.30
    assert get_engagement_multiplier(2.0) == 1.30
    assert get_engagement_multiplier(3.99) == 1.30
    
    # Boundary: 4%+ = 1.50
    assert get_engagement_multiplier(4.0) == 1.50
    assert get_engagement_multiplier(5.5) == 1.50

def test_calculate_ocv():
    # Boundary: views < 500 => ocv = 0
    assert calculate_ocv(499, 50.0, 1.5) == 0.0
    assert calculate_ocv(0, 50.0, 1.5) == 0.0
    
    # Boundary: views >= 500 => computed
    # views = 1000 => (1000/1000) * ret_mult * eng_mult = 1 * ret_mult * eng_mult
    # ret_mult = 1.0 (for 45.0), eng_mult = 1.15 (for 1.5) => 1 * 1.0 * 1.15 = 1.15
    assert calculate_ocv(1000, 45.0, 1.5) == 1.15
    
    # another case
    # views = 2000, retention = 30.0 (0.85), engagement = 0.4 (0.80)
    # (2000/1000) * 0.85 * 0.80 = 2 * 0.85 * 0.80 = 1.36
    assert calculate_ocv(2000, 30.0, 0.4) == 1.36
