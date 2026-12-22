#!/bin/sh
# Crea ChecklistTracciabilita.exe da qualsiasi sistema con Go installato.
# Uso: sh build.sh 1.8.0   (senza numero: copia di prova, che non si aggiorna da sola)
set -e
cd "$(dirname "$0")"
v="${1#v}"
go run github.com/tc-hib/go-winres@v0.3.3 make --in winres/winres.json --arch amd64 --file-version "${v:-0.0.0}.0" --product-version "${v:-0.0.0}.0"
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-H windowsgui -X main.version=${v:-dev}" -o ChecklistTracciabilita.exe .
