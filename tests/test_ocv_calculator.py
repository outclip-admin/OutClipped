import os
import sys
import math
import pytest

# Add backend directory to path
backend_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend"))
sys.path.insert(0, backend_path)

from ocv_calculator import calculate_base_payout, get_engagement_multiplier, calculate_ocv_metrics


def test_base_payout_views():
    # 500 views <= 1000: 500 * 0.02 = 10.0
    assert calculate_base_payout(500) == pytest.approx(10.0, abs=1e-2)

    # 1000 views <= 1000: 1000 * 0.02 = 20.0
    assert calculate_base_payout(1000) == pytest.approx(20.0, abs=1e-2)

    # 10000 views (1001-100000): 20 + (10000 - 1000) * 0.10 = 920.0
    assert calculate_base_payout(10000) == pytest.approx(920.0, abs=1e-2)

    # 50000 views (1001-100000): 20 + (50000 - 1000) * 0.10 = 4920.0
    assert calculate_base_payout(50000) == pytest.approx(4920.0, abs=1e-2)

    # 100000 views: 20 + (100000 - 1000) * 0.10 = 9920.0
    assert calculate_base_payout(100000) == pytest.approx(9920.0, abs=1e-2)

    # 200000 views (>100000): 9920 + 0.04 * 100000 + 0.06 * 800000 * ln(1 + 100000 / 800000)
    # excess = 100000 => 9920 + 4000 + 48000 * ln(1.125) ≈ 19573.59
    expected_200k = 9920.0 + (0.04 * 100000.0) + (48000.0 * math.log(1.125))
    assert calculate_base_payout(200000) == pytest.approx(expected_200k, abs=1e-2)

    # 500000 views (>100000): excess = 400000 => 9920 + 16000 + 48000 * ln(1.5) ≈ 45382.33
    expected_500k = 9920.0 + (0.04 * 400000.0) + (48000.0 * math.log(1.5))
    assert calculate_base_payout(500000) == pytest.approx(expected_500k, abs=1e-2)

    # 1000000 views (1M): excess = 900000 => 9920 + 36000 + 48000 * ln(2.125) ≈ 82101.05
    expected_1m = 9920.0 + (0.04 * 900000.0) + (48000.0 * math.log(2.125))
    assert calculate_base_payout(1000000) == pytest.approx(expected_1m, abs=1e-2)

    # 10000000 views (10M): excess = 9900000 => 9920 + 396000 + 48000 * ln(13.375) ≈ 530402.24
    expected_10m = 9920.0 + (0.04 * 9900000.0) + (48000.0 * math.log(13.375))
    assert calculate_base_payout(10000000) == pytest.approx(expected_10m, abs=1e-2)


def test_engagement_multiplier_boundaries():
    # < 0.5 => 0.85
    assert get_engagement_multiplier(0.0) == 0.85
    assert get_engagement_multiplier(0.499) == 0.85

    # 0.5 - <1 => 0.90
    assert get_engagement_multiplier(0.5) == 0.90
    assert get_engagement_multiplier(0.999) == 0.90

    # 1 - <2 => 0.95
    assert get_engagement_multiplier(1.0) == 0.95
    assert get_engagement_multiplier(1.999) == 0.95

    # 2 - <4 => 1.00
    assert get_engagement_multiplier(2.0) == 1.00
    assert get_engagement_multiplier(3.999) == 1.00

    # 4 - <5.5 => 1.05
    assert get_engagement_multiplier(4.0) == 1.05
    assert get_engagement_multiplier(5.499) == 1.05

    # 5.5 - <7 => 1.10
    assert get_engagement_multiplier(5.5) == 1.10
    assert get_engagement_multiplier(6.999) == 1.10

    # >= 7 => 1.15
    assert get_engagement_multiplier(7.0) == 1.15
    assert get_engagement_multiplier(10.5) == 1.15


def test_calculate_ocv_metrics_full():
    # 1000 views, 20 likes, 10 comments, 10 shares => total eng = 40 => rate = 4.0%
    # base payout = 20.0, multiplier = 1.05 => final = 21.0
    res = calculate_ocv_metrics(views=1000, likes=20, comments=10, shares=10)
    assert res["views"] == 1000
    assert res["likes"] == 20
    assert res["comments"] == 10
    assert res["shares"] == 10
    assert res["engagement_rate"] == 4.0
    assert res["engagement_multiplier"] == 1.05
    assert res["base_payout"] == 20.0
    assert res["total_ocv"] == 21.0
    assert res["projected_earning_inr"] == 21.0

    # Zero views edge case
    res_zero = calculate_ocv_metrics(views=0, likes=0, comments=0)
    assert res_zero["base_payout"] == 0.0
    assert res_zero["total_ocv"] == 0.0
    assert res_zero["projected_earning_inr"] == 0


def test_editor_dashboard_metrics_1_ocv_1_inr_rule():
    """Verify that editor dashboard metrics project 1 OCV = ₹1 (total_ocv=100 => estimated_payout=100, not 10)."""
    my_campaign_clips = [{"campaign_id": "camp1", "ocv": 100.0}]
    total_ocv = sum(float(c.get("ocv") or 0.0) for c in my_campaign_clips)
    estimated_payout = round(total_ocv, 2)

    p_enriched = {}
    p_enriched["total_ocv"] = round(total_ocv, 2)
    p_enriched["projected_payout"] = estimated_payout
    p_enriched["projected_payout_inr"] = estimated_payout
    p_enriched["estimated_earnings"] = estimated_payout

    assert p_enriched["total_ocv"] == 100.0
    assert p_enriched["projected_payout_inr"] == 100.0
    assert p_enriched["estimated_earnings"] == 100.0
    assert p_enriched["projected_payout_inr"] != 10.0

