"""Encode exported RGBA sprites without losing edge or texture detail."""

from pathlib import Path
import sys

from PIL import Image


def encode(source: Path, destination: Path) -> None:
    with Image.open(source) as image:
        image.save(destination, format="WEBP", lossless=True, exact=True, method=1)


if __name__ == "__main__":
    encode(Path(sys.argv[1]), Path(sys.argv[2]))
