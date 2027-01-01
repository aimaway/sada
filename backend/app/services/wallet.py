"""Seul endroit qui modifie le solde d'un professionnel : chaque mouvement laisse une ligne."""
from sqlalchemy.orm import Session

from app.models import ProviderProfile, WalletEntry


def move(db: Session, pp: ProviderProfile, amount: int, kind: str, label: str) -> None:
    if amount:
        pp.wallet_balance = (pp.wallet_balance or 0) + amount
        db.add(WalletEntry(user_id=pp.user_id, amount=amount, kind=kind, label=label[:200], status="done"))
