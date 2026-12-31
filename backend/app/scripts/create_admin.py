"""Cree le premier administrateur : python -m app.scripts.create_admin +2126XXXXXXXX "Nom" """
import getpass
import sys

from app.database import SessionLocal
from app.main import get_password_hash
from app.models import User, UserRole


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    phone, name = sys.argv[1:]
    password = getpass.getpass("Mot de passe (12 caracteres minimum) : ")
    if len(password) < 12:
        sys.exit("Mot de passe trop court.")
    db = SessionLocal()
    try:
        if db.query(User).filter(User.phone == phone).first():
            sys.exit("Ce numero est deja utilise.")
        db.add(User(phone=phone, full_name=name, role=UserRole.ADMIN, status="active",
                    phone_verified=True, password_hash=get_password_hash(password)))
        db.commit()
        print("Administrateur cree. Activez ensuite la double authentification.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
