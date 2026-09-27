# backend/test_settlement.py
import logging
import pytest
from services.settlement import (
    calculate_editor_payout,
    calculate_campaign_settlement_distribution,
    get_campaign_max_payout_cap,
)


def test_standard_payout_calculation():
    """Verify standard formula: (editor_valid_ocv / total_campaign_ocv) * campaign_bounty_pool"""
    # 5,000 OCV out of 20,000 total OCV with a 10,000 bounty pool -> 25% = 2,500.00
    payout = calculate_editor_payout(
        editor_valid_ocv=5000.0,
        total_campaign_ocv=20000.0,
        campaign_bounty_pool=10000.0,
        editor_id="ed_1"
    )
    assert payout == 2500.00


def test_rounding_precision():
    """Verify rounding cleanly to 2 decimal places using Decimal."""
    # 1 OCV out of 3 total OCV with 100 bounty pool -> 33.3333... -> 33.33
    payout = calculate_editor_payout(
        editor_valid_ocv=1.0,
        total_campaign_ocv=3.0,
        campaign_bounty_pool=100.0,
        editor_id="ed_precision"
    )
    assert payout == 33.33

    # 2 OCV out of 3 total OCV with 100 bounty pool -> 66.6666... -> 66.67
    payout2 = calculate_editor_payout(
        editor_valid_ocv=2.0,
        total_campaign_ocv=3.0,
        campaign_bounty_pool=100.0,
        editor_id="ed_precision_2"
    )
    assert payout2 == 66.67


def test_zero_total_campaign_ocv():
    """If total_campaign_ocv <= 0, payout must be 0 (prevent division by zero)."""
    assert calculate_editor_payout(
        editor_valid_ocv=100.0,
        total_campaign_ocv=0.0,
        campaign_bounty_pool=5000.0,
        editor_id="ed_zero_total"
    ) == 0.0

    assert calculate_editor_payout(
        editor_valid_ocv=100.0,
        total_campaign_ocv=-50.0,
        campaign_bounty_pool=5000.0
    ) == 0.0


def test_zero_editor_valid_ocv():
    """If an editor has 0 valid OCV, payout must be 0."""
    assert calculate_editor_payout(
        editor_valid_ocv=0.0,
        total_campaign_ocv=1000.0,
        campaign_bounty_pool=5000.0,
        editor_id="ed_zero_ocv"
    ) == 0.0

    assert calculate_editor_payout(
        editor_valid_ocv=-10.0,
        total_campaign_ocv=1000.0,
        campaign_bounty_pool=5000.0
    ) == 0.0


def test_zero_or_negative_bounty_pool():
    """If bounty pool is zero or negative, payout must be 0."""
    assert calculate_editor_payout(
        editor_valid_ocv=500.0,
        total_campaign_ocv=1000.0,
        campaign_bounty_pool=0.0
    ) == 0.0

    assert calculate_editor_payout(
        editor_valid_ocv=500.0,
        total_campaign_ocv=1000.0,
        campaign_bounty_pool=-1000.0
    ) == 0.0


def test_max_payout_cap_per_editor():
    """Respect any maximum payout cap per editor if defined in campaign settings."""
    # Without cap: (800 / 1000) * 10,000 = 8,000
    # With cap of 3,000: should be capped to 3,000.00
    payout = calculate_editor_payout(
        editor_valid_ocv=800.0,
        total_campaign_ocv=1000.0,
        campaign_bounty_pool=10000.0,
        max_payout_cap=3000.0,
        editor_id="ed_capped"
    )
    assert payout == 3000.00

    # If cap is higher than calculated share, calculated share is retained
    payout_uncapped = calculate_editor_payout(
        editor_valid_ocv=200.0,
        total_campaign_ocv=1000.0,
        campaign_bounty_pool=10000.0,
        max_payout_cap=5000.0,
        editor_id="ed_under_cap"
    )
    assert payout_uncapped == 2000.00


def test_campaign_settlement_distribution():
    """Test full campaign settlement distribution for multiple editors."""
    campaign = {
        "campaign_id": "camp_abc",
        "bounty_pool": 10000.0,
        "settings": {
            "max_payout_per_editor": 6000.0
        }
    }
    editor_ocv_map = {
        "editor_1": 7000.0,  # 70% -> 7,000 -> capped at 6,000
        "editor_2": 2000.0,  # 20% -> 2,000
        "editor_3": 1000.0,  # 10% -> 1,000
        "editor_4": 0.0,     # 0% -> 0
    }
    payouts = calculate_campaign_settlement_distribution(campaign, editor_ocv_map)

    assert payouts["editor_1"] == 6000.00
    assert payouts["editor_2"] == 2000.00
    assert payouts["editor_3"] == 1000.00
    assert payouts["editor_4"] == 0.00


def test_debug_logging(caplog):
    """Verify debug logging displays editor_id, editor_ocv, total_campaign_ocv, bounty_pool, and calculated_payout."""
    with caplog.at_level(logging.INFO, logger="outclip.settlement"):
        calculate_editor_payout(
            editor_valid_ocv=2500.0,
            total_campaign_ocv=10000.0,
            campaign_bounty_pool=5000.0,
            editor_id="editor_test_log"
        )

    log_text = caplog.text
    assert "editor_id=editor_test_log" in log_text
    assert "editor_ocv=2500.00" in log_text
    assert "total_campaign_ocv=10000.00" in log_text
    assert "bounty_pool=5000.00" in log_text
    assert "calculated_payout=1250.00" in log_text


@pytest.mark.anyio
async def test_complete_campaign_and_credit_wallets_formula_integration():
    """Verify complete_campaign_and_credit_wallets applies proportional payout formula."""
    from unittest.mock import MagicMock, patch
    from routers.campaigns import complete_campaign_and_credit_wallets

    mock_supabase = MagicMock()
    mock_campaign = {
        "campaign_id": "camp_test_123",
        "status": "PENDING_REVIEW",
        "bounty_pool": 12000.0,
        "title": "Test Bounty Campaign"
    }
    mock_clips = [
        {"editor_id": "editor_A", "ocv": 3000.0, "is_deleted": False},
        {"editor_id": "editor_A", "ocv": 1000.0, "is_deleted": False},
        {"editor_id": "editor_B", "ocv": 2000.0, "is_deleted": False},
    ]

    updated_participations = {}

    def mock_table(table_name):
        q = MagicMock()
        if table_name == "campaigns":
            q.select.return_value.eq.return_value.single.return_value.execute.return_value.data = mock_campaign
        elif table_name == "clips":
            q.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value.data = mock_clips
        elif table_name == "participations":
            def capture_update(data):
                upd_q = MagicMock()
                def capture_eq1(f1, v1):
                    eq_q2 = MagicMock()
                    def capture_eq2(f2, v2):
                        exec_q = MagicMock()
                        ed = v2 if f2 == "editor_id" else v1
                        updated_participations[ed] = data
                        return exec_q
                    eq_q2.eq.side_effect = capture_eq2
                    return eq_q2
                upd_q.eq.side_effect = capture_eq1
                return upd_q
            q.update.side_effect = capture_update
        elif table_name == "users":
            q.select.return_value.eq.return_value.single.return_value.execute.return_value.data = {
                "wallet_balance": 100.0,
                "total_earnings": 100.0,
                "pending_payout": 0.0,
                "total_ocv": 0.0
            }
            q.update.return_value.eq.return_value.execute.return_value = MagicMock()
        elif table_name == "payouts":
            q.select.return_value.eq.return_value.eq.return_value.execute.return_value.data = []
            q.insert.return_value.execute.return_value = MagicMock()
        return q

    mock_supabase.table.side_effect = mock_table

    with patch("routers.campaigns.supabase", mock_supabase):
        result = await complete_campaign_and_credit_wallets("camp_test_123")

    assert result["status"] == "COMPLETED"
    payout_dict = {p["editor_id"]: p["amount"] for p in result["payouts"]}

    # editor_A has 4,000 / 6,000 * 12,000 = 8,000.00
    # editor_B has 2,000 / 6,000 * 12,000 = 4,000.00
    assert payout_dict["editor_A"] == 8000.00
    assert payout_dict["editor_B"] == 4000.00
    assert updated_participations["editor_A"]["payout_amount"] == 8000.00
    assert updated_participations["editor_B"]["payout_amount"] == 4000.00

