# Simulate each female Sim wearing its own e2e lashes, plus Sim 0's set on everyone. Args: scratch folder. Four at a time.
S=$1; mkdir -p $S/final $S/self
(for i in 0 1 2 3; do (for k in 0 1 2 3 4 6 8; do [ $((k%4)) = $i ] && echo $k; done | while read k; do mkdir -p $S/self/$k; SHARD=$k/10 npx tsx tools/lashNearest.ts $S/self/$k $S/e2e/lash$k.package $S/e2e/lash0.package 2>/dev/null; cp $S/self/$k/m1_sim$k.json $S/final/m0_sim$k.json; done) & done; wait)
