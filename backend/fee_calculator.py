# backend/fee_calculator.py

# Razorpay X Payout Rates (current as of GST 18%)
# Slab rates: (max_amount, base_fee)
# If amount is <= 1000, base fee is 1.00 for UPI and 4.00 for Bank/IMPS.
# If amount is <= 25000, base fee is 2.00 for UPI and 8.00 for Bank/IMPS.
# Otherwise, base fee is 4.00 for UPI and 9.00 for Bank/IMPS.
UPI_SLABS = [
    (1000.0, 1.00),
    (25000.0, 2.00),
    (float('inf'), 4.00)
]

BANK_SLABS = [
    (1000.0, 4.00),
    (25000.0, 8.00),
    (float('inf'), 9.00)
]

GST_RATE = 0.18

def calculate_payout_fees(amount: float, mode: str) -> dict:
    """
    Calculates the Razorpay payout fee, GST, and net amount.
    Returns a dict: {
        "withdrawal_amount": float,
        "transfer_charge": float,
        "gst": float,
        "net_amount": float
    }
    """
    mode = mode.upper()
    slabs = UPI_SLABS if mode == "UPI" else BANK_SLABS
    
    base_fee = 0.0
    for limit, fee in slabs:
        if amount <= limit:
            base_fee = fee
            break
            
    gst = round(base_fee * GST_RATE, 2)
    transfer_charge = round(base_fee, 2)
    net_amount = round(amount - transfer_charge - gst, 2)
    
    return {
        "withdrawal_amount": round(amount, 2),
        "transfer_charge": transfer_charge,
        "gst": gst,
        "net_amount": max(0.0, net_amount)
    }
