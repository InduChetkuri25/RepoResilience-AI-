import os
import subprocess
import tempfile
from pathlib import Path

BILLING = '''"""Billing rules for the synthetic Continuity Lab."""
from decimal import Decimal, ROUND_HALF_UP
from payments import charge_mock


def invoice_total(subtotal, tax_rate):
    """Return a tax-inclusive invoice total rounded to the nearest cent."""
    return (subtotal * (1 + tax_rate)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def checkout(subtotal, tax_rate):
    return charge_mock(invoice_total(subtotal, tax_rate))
'''

FILES = {
    "README.md": """# Continuity Lab

Synthetic checkout workspace. All contributors and business records are fictional.

The billing module calculates a tax-inclusive total and calls the mock payments provider.
If checkout fails, locate the invoice calculation before inspecting the payments adapter.
The recovery exercise verifies decimal rounding, zero tax and the mock checkout journey.
""",
    "billing.py": BILLING,
    "payments.py": '''"""Synthetic payment provider. No network calls are made."""


def charge_mock(amount):
    return {"status": "accepted", "amount": str(amount)}
''',
    "inventory.py": '''def in_stock(available, quantity):
    return 0 < quantity <= available
''',
    "auth.py": '''def session_active(expiry, now):
    return now < expiry
''',
    "customers.py": '''def active_customers(records):
    return [record for record in records if record["active"]]
''',
    "notifications.py": '''def receipt_message(invoice_id):
    return f"Receipt available for {invoice_id}"
''',
    "reporting.py": '''def count_accepted(receipts):
    return sum(receipt["status"] == "accepted" for receipt in receipts)
''',
    "tests/test_billing.py": '''from decimal import Decimal
from billing import checkout


def test_checkout_rounding():
    result = checkout(Decimal("19.99"), Decimal("0.075"))
    assert result == {"status": "accepted", "amount": "21.49"}
''',
}
CHECKS = (
    ("Tax-inclusive invoice", "19.99", "0.075", "21.49"),
    ("Zero tax", "19.99", "0.00", "19.99"),
    ("Half-cent rounds up", "1.00", "0.005", "1.01"),
)


def demo_archive(revised=False):
    with tempfile.TemporaryDirectory(prefix="rr-demo-") as directory:
        root = Path(directory)
        for name, source in FILES.items():
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(source, encoding="utf-8")
        environment = {
            "PATH": os.defpath, "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_AUTHOR_DATE": "2026-01-03T12:00:00Z", "GIT_COMMITTER_DATE": "2026-01-03T12:00:00Z",
        }

        def git(*args):
            return subprocess.run(["git", "-c", "core.hooksPath=/dev/null", *args], cwd=root,
                                  env=environment, check=True, capture_output=True, timeout=8).stdout

        git("init", "-q", "-b", "main", "--template=")
        git("add", "README.md")
        git("-c", "user.name=Maya Chen", "-c", "user.email=maya@example.invalid",
            "commit", "-qm", "Document synthetic checkout recovery")
        git("add", ".")
        git("-c", "user.name=Maya Chen", "-c", "user.email=maya@example.invalid",
            "commit", "-qm", "Add Decimal billing and mock checkout regression")
        if revised:
            billing = root / "billing.py"
            billing.write_text(BILLING.replace("    return (subtotal *", "    if subtotal < Decimal(\"5.00\"):\n        tax_rate = Decimal(\"0\")\n    return (subtotal *"),
                               encoding="utf-8")
            git("add", "billing.py")
            git("-c", "user.name=Maya Chen", "-c", "user.email=maya@example.invalid",
                "commit", "-qm", "Exempt synthetic invoices under five dollars from tax")
        return git("rev-parse", "HEAD").decode().strip(), git("archive", "--format=zip", "HEAD")


def run_recovery(repair, revised=False):
    from decimal import Decimal, ROUND_DOWN, ROUND_HALF_UP

    def checkout(subtotal, tax, mode):
        rounding = ROUND_HALF_UP if mode == "half-up" else ROUND_DOWN
        rate = Decimal(tax)
        if revised and Decimal(subtotal) < Decimal("5.00"):
            rate = Decimal(0)
        total = (Decimal(subtotal) * (1 + rate)).quantize(Decimal("0.01"), rounding=rounding)
        return {"status": "accepted", "amount": str(total)}

    def execute(mode):
        results = []
        checks = CHECKS if not revised else CHECKS[:2] + (
            ("Small invoice tax exemption", "1.00", "0.005", "1.00"),
            ("Threshold invoice remains taxable", "5.00", "0.001", "5.01"),
        )
        for name, subtotal, tax, expected in checks:
            receipt = checkout(subtotal, tax, mode)
            results.append({"name": name, "expected": expected, "actual": receipt["amount"],
                            "passed": receipt == {"status": "accepted", "amount": expected}})
        return results

    return {"baseline": execute("truncate"), "recovery": execute(repair),
            "scenario": "Synthetic checkout rounding regression"}
