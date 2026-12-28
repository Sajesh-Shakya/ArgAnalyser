#!/bin/zsh -l
cd "$(dirname "$0")/server" && exec uv run python app.py
