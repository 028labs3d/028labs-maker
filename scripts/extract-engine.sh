#!/usr/bin/env bash
# Regenera public/engine.js a partir do index.html do site original (somente leitura). Uso: scripts/extract-engine.sh /caminho/028labs3d.github.io
# ATENÇÃO: o engine.js atual tem desvios do original marcados com "MAKER" (preço mínimo); regenerar os apaga.
# As faixas de linha valem para o commit 14f8706; confira-as antes de usar com outra versão.
set -euo pipefail
SRC="$1/index.html"; COMMIT=$(git -C "$1" rev-parse --short HEAD)
{
echo "// Motor de cálculo do 028Labs Maker."
echo "// Extraído SEM ALTERAÇÕES de 028labs3d/028labs3d.github.io@$COMMIT (index.html) por scripts/extract-engine.sh."
echo "// Não edite as fórmulas aqui sem rodar \`npm test\` (autotestes originais + casos de referência)."
echo "const fmtR = n => (isFinite(n)?n:0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});"
echo "const fmtP = n => ((isFinite(n)?n:0)*100).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';"
sed -n 337,395p "$SRC"; echo; sed -n 422,434p "$SRC"; echo; sed -n 855,1263p "$SRC" | sed '/^function applyTheme/,/^}/d'; echo; sed -n 1323,1857p "$SRC"
echo
echo "export { codigoPedido, DEFAULT_CONFIG, FAIXAS_SHOPEE_2026, faixasMercadoLivre, SEM_TAXA, precoGrama, custoHoraImpressora, faixasDoCanal, computePricing, calcularProducaoLote, calcPedidoCore, somaPercentuais, maiorComissaoCanal, cfgMarketplace, descreverFaixa, fmtR, fmtP, esc, runSelfTests };"
} > public/engine.js
