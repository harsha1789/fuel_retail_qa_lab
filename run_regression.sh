#!/bin/bash
# Runs the ETL for both releases and the automated test suite against each,
# saving results to output/test_results_r<release>.txt so you can compare them.
cd "$(dirname "$0")" || exit 1
for rel in 1.0 1.1; do
  echo "================ RELEASE $rel ================"
  python3 pipeline/etl.py --release "$rel" > /dev/null
  python3 -m unittest discover -s tests -v 2>&1 | tee "output/test_results_r$rel.txt" | grep -E "\.\.\. |^Ran|^OK|^FAILED"
done
echo
echo "Detailed failures: output/test_results_r1.0.txt and output/test_results_r1.1.txt"
echo "The warehouse now holds release 1.1. Both releases are kept in warehouse/energy_dw_r1.0.db and _r1.1.db"
