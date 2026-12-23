#!/bin/bash
# misura.sh <nome> <minuti> : swap, disco, latenza delle rotte leggere. Sola lettura.
N=$1; S=$((${2:-10}*60)); O=$HOME/misure; mkdir -p $O; L=$O/$N.lat; : > $L
v(){ awk '/^pswpin|^pswpout|^pgmajfault/{printf "%s ",$2}' /proc/vmstat; awk '$3=="sda"{printf "%d %d ",$6*512/1048576,$10*512/1048576}' /proc/diskstats; awk '/^full/{split($5,a,"=");printf "%s ",a[2]}' /proc/pressure/memory /proc/pressure/io; }
A=($(v)); T0=$(date +%s)
while [ $(( $(date +%s)-T0 )) -lt $S ]; do curl -s -o /dev/null -m 30 -w '%{time_total}\n' localhost:3001/visits >> $L; sleep 1; done
B=($(v)); D=$(( $(date +%s)-T0 ))
P=$(systemctl show -p MainPID --value warera-cache)
{ echo "== $N $(date -Is) durata ${D}s"; echo "swapin/s $(( (B[0]-A[0])/D )) swapout/s $(( (B[1]-A[1])/D )) majfault/s $(( (B[2]-A[2])/D )) letti MB $((B[3]-A[3])) scritti MB $((B[4]-A[4])) stallo mem ms/s $(( (B[5]-A[5])/D/1000 )) stallo io ms/s $(( (B[6]-A[6])/D/1000 ))"
sort -n $L | awk '{a[NR]=$1}END{printf "latenza n %d p50 %.0f ms p95 %.0f ms p99 %.0f ms max %.0f ms oltre1s %d\n",NR,a[int(NR*.5)]*1000,a[int(NR*.95)]*1000,a[int(NR*.99)]*1000,a[NR]*1000,n}{if($1>1)n++}'
awk '/^VmRSS|^VmSwap/{printf "%s %d MB  ",$1,$2/1024}END{print ""}' /proc/$P/status; free -m | awk 'NR>1'; cat /sys/kernel/debug/zswap/stored_pages 2>/dev/null; } | tee $O/$N.txt
