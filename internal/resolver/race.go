package resolver

import (
	"context"
	"net"
	"sort"
	"sync"
	"time"
)

// racer 对候选 IP 并发拨号并按握手耗时排序；失败项排在末尾。
type racer struct {
	timeout time.Duration
	latency *latencyCache
	dial    func(context.Context, string, string) (net.Conn, error)
	now     func() time.Time
}

const maxRaceCandidates = 32

// raceGrace 是首个成功候选出现后，留给其他候选的额外窗口：
// 超过这个窗口就不再等死 IP，避免把它们 2s 的超时算进每次解析。
const raceGrace = 150 * time.Millisecond

// Sort 按 port 对候选 IP 做 TCP 竞速；时延缓存按 ip:port 区分。
func (r *racer) Sort(ctx context.Context, port string, ips []net.IP) []net.IP {
	now := r.now()
	type probe struct {
		idx     int
		ip      net.IP
		latency time.Duration
		ok      bool
	}
	probeCount := len(ips)
	if probeCount > maxRaceCandidates {
		probeCount = maxRaceCandidates
	}
	tail := ips[probeCount:]
	probes := make([]probe, probeCount)
	probeCtx, stopProbes := context.WithCancel(ctx)
	defer stopProbes()
	success := make(chan struct{}, 1)
	cachedOK := false
	var wg sync.WaitGroup
	for i := 0; i < probeCount; i++ {
		ip := ips[i]
		key := net.JoinHostPort(ip.String(), port)
		probes[i] = probe{idx: i, ip: ip}
		if latency, ok, found := r.latency.get(key, now); found {
			probes[i].latency, probes[i].ok = latency, ok
			if ok {
				cachedOK = true
			}
			continue
		}
		wg.Add(1)
		go func(p *probe, key string) {
			defer wg.Done()
			start := r.now()
			attemptCtx, cancel := context.WithTimeout(probeCtx, r.timeout)
			conn, err := r.dial(attemptCtx, "tcp", key)
			cancel()
			if err != nil {
				if conn != nil {
					conn.Close()
				}
				if probeCtx.Err() == nil {
					r.latency.put(key, 0, false, now)
				}
				return
			}
			conn.Close()
			p.ok = true
			p.latency = r.now().Sub(start)
			r.latency.put(key, p.latency, true, now)
			select {
			case success <- struct{}{}:
			default:
			}
		}(&probes[i], key)
	}
	if cachedOK {
		select {
		case success <- struct{}{}:
		default:
		}
	}
	go func() {
		select {
		case <-success:
			timer := time.NewTimer(raceGrace)
			defer timer.Stop()
			select {
			case <-timer.C:
				stopProbes()
			case <-probeCtx.Done():
			}
		case <-probeCtx.Done():
		}
	}()
	wg.Wait()

	anyOK := false
	for _, p := range probes {
		if p.ok {
			anyOK = true
			break
		}
	}
	if !anyOK {
		return ips
	}
	sort.SliceStable(probes, func(i, j int) bool {
		if probes[i].ok != probes[j].ok {
			return probes[i].ok
		}
		if !probes[i].ok {
			return probes[i].idx < probes[j].idx
		}
		if probes[i].latency != probes[j].latency {
			return probes[i].latency < probes[j].latency
		}
		return probes[i].idx < probes[j].idx
	})
	out := make([]net.IP, 0, len(ips))
	for _, p := range probes {
		if p.ok {
			out = append(out, p.ip)
		}
	}
	out = append(out, tail...)
	for _, p := range probes {
		if !p.ok {
			out = append(out, p.ip)
		}
	}
	return out
}
