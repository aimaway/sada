"""Seul endroit qui modifie un solde : chaque mouvement laisse une ligne."""
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import ProviderProfile, User, WalletEntry


def move(db: Session, pp: ProviderProfile, amount: int, kind: str, label: str) -> None:
    if amount:
        pp.wallet_balance = (pp.wallet_balance or 0) + amount
        db.add(WalletEntry(user_id=pp.user_id, amount=amount, kind=kind, label=label[:200], status="done"))


def credit(db: Session, user_id: int) -> int:
    """Credit d'un client : la somme de ses lignes confirmees."""
    return int(db.query(func.coalesce(func.sum(WalletEntry.amount), 0))
               .filter(WalletEntry.user_id == user_id, WalletEntry.status == "done").scalar())


def available(db: Session, user: User) -> int:
    if user.role == "customer":
        return credit(db, user.id)
    pp = db.query(ProviderProfile).filter(ProviderProfile.user_id == user.id).first()
    return (pp.wallet_balance or 0) if pp else 0


def pay(db: Session, user: User, amount: int, label: str) -> bool:
    """Debite le solde si celui-ci suffit. Le verrou evite de depenser deux fois la meme somme."""
    if user.role == "customer":
        db.query(User).filter(User.id == user.id).with_for_update().first()
        if credit(db, user.id) < amount:
            return False
        db.add(WalletEntry(user_id=user.id, amount=-amount, kind="pack", label=label[:200], status="done"))
        return True
    pp = db.query(ProviderProfile).filter(ProviderProfile.user_id == user.id).populate_existing().with_for_update().first()
    if not pp or (pp.wallet_balance or 0) < amount:
        return False
    move(db, pp, -amount, "pack", label)
    return True
