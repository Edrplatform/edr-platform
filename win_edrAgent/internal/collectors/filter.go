// Package collectors provides event filtering to reduce noise.
package collectors

import (
	"net"
	"path/filepath"
	"regexp"
	"strings"
	"sync"

	"github.com/edr-platform/win-agent/internal/event"
	"github.com/edr-platform/win-agent/internal/logging"
)

// Filter applies exclusion rules to events.
type Filter struct {
	logger *logging.Logger
	mu     sync.RWMutex

	// Exclusion lists
	excludeProcesses map[string]bool
	excludeIPs       []*net.IPNet
	excludeRegistry  []string
	excludePaths     []*regexp.Regexp

	// Include lists (override exclude)
	includePaths []*regexp.Regexp

	// Metrics
	totalEvents    uint64
	filteredEvents uint64
}

// FilterConfig holds filter configuration.
type FilterConfig struct {
	ExcludeProcesses []string
	ExcludeIPs       []string
	ExcludeRegistry  []string
	ExcludePaths     []string
	IncludePaths     []string
}

// NewFilter creates a new event filter.
func NewFilter(cfg FilterConfig, logger *logging.Logger) *Filter {
	f := &Filter{
		logger:           logger,
		excludeProcesses: make(map[string]bool),
	}

	// Parse exclude processes
	for _, p := range cfg.ExcludeProcesses {
		f.excludeProcesses[strings.ToLower(p)] = true
	}

	// Parse exclude IPs
	for _, ip := range cfg.ExcludeIPs {
		if strings.Contains(ip, "/") {
			_, network, err := net.ParseCIDR(ip)
			if err == nil {
				f.excludeIPs = append(f.excludeIPs, network)
			}
		} else {
			// Single IP - convert to /32
			parsed := net.ParseIP(ip)
			if parsed != nil {
				var mask net.IPMask
				if parsed.To4() != nil {
					mask = net.CIDRMask(32, 32)
				} else {
					mask = net.CIDRMask(128, 128)
				}
				f.excludeIPs = append(f.excludeIPs, &net.IPNet{IP: parsed, Mask: mask})
			}
		}
	}

	// Parse registry patterns
	f.excludeRegistry = cfg.ExcludeRegistry

	// Parse path patterns
	for _, p := range cfg.ExcludePaths {
		pattern := pathToRegex(p)
		if re, err := regexp.Compile(pattern); err == nil {
			f.excludePaths = append(f.excludePaths, re)
		}
	}

	for _, p := range cfg.IncludePaths {
		pattern := pathToRegex(p)
		if re, err := regexp.Compile(pattern); err == nil {
			f.includePaths = append(f.includePaths, re)
		}
	}

	if logger != nil {
		logger.Infof("Filter initialized: %d processes, %d IPs, %d registry, %d paths excluded",
			len(f.excludeProcesses), len(f.excludeIPs), len(f.excludeRegistry), len(f.excludePaths))
	}

	return f
}

// pathToRegex converts a glob pattern to a regex with directory-prefix matching.
// The generated regex matches the exact path or any path under it (subpaths/files).
// Requiring a separator (\ or /) after the pattern prevents false matches on same-prefix paths (e.g. Temp vs Temporary).
func pathToRegex(pattern string) string {
	// Escape regex special characters except * and ?
	pattern = regexp.QuoteMeta(pattern)
	// Convert glob wildcards to regex
	pattern = strings.ReplaceAll(pattern, `\*`, `.*`)
	pattern = strings.ReplaceAll(pattern, `\?`, `.`)
	// Match exact path or path + separator + anything (directory-prefix / subpath matching)
	return "(?i)^" + pattern + `($|[\\/].*)`
}

// ShouldFilter returns true if the event should be filtered out.
func (f *Filter) ShouldFilter(evt *event.Event) bool {
	f.mu.RLock()
	defer f.mu.RUnlock()

	f.totalEvents++

	switch evt.Type {
	case event.EventTypeProcess:
		if f.filterProcess(evt) {
			f.filteredEvents++
			return true
		}

	case event.EventTypeNetwork:
		if f.filterNetwork(evt) {
			f.filteredEvents++
			return true
		}

	case event.EventTypeRegistry:
		if f.filterRegistry(evt) {
			f.filteredEvents++
			return true
		}

	case event.EventTypeFile:
		if f.filterFile(evt) {
			f.filteredEvents++
			return true
		}
	}

	return false
}

// filterProcess checks if a process event should be filtered.
func (f *Filter) filterProcess(evt *event.Event) bool {
	name, ok := evt.Data["name"].(string)
	if !ok {
		return false
	}

	// Check exclusion list
	if f.excludeProcesses[strings.ToLower(name)] {
		return true
	}

	// Check executable path
	if exe, ok := evt.Data["executable"].(string); ok {
		if f.matchesExcludePath(exe) && !f.matchesIncludePath(exe) {
			return true
		}
	}

	return false
}

// filterNetwork checks if a network event should be filtered.
func (f *Filter) filterNetwork(evt *event.Event) bool {
	// Check source IP
	if srcIP, ok := evt.Data["source_ip"].(string); ok {
		if f.isExcludedIP(srcIP) {
			return true
		}
	}

	// Check destination IP
	if dstIP, ok := evt.Data["destination_ip"].(string); ok {
		if f.isExcludedIP(dstIP) {
			return true
		}
	}

	// Filter localhost connections
	if srcIP, _ := evt.Data["source_ip"].(string); srcIP == "127.0.0.1" || srcIP == "::1" {
		return true
	}

	return false
}

// filterRegistry checks if a registry event should be filtered.
func (f *Filter) filterRegistry(evt *event.Event) bool {
	keyPath, ok := evt.Data["key_path"].(string)
	if !ok {
		return false
	}

	keyPath = strings.ToLower(keyPath)
	for _, pattern := range f.excludeRegistry {
		if strings.Contains(keyPath, strings.ToLower(pattern)) {
			return true
		}
	}

	return false
}

// filterFile checks if a file event should be filtered.
func (f *Filter) filterFile(evt *event.Event) bool {
	path, ok := evt.Data["path"].(string)
	if !ok {
		return false
	}

	// Check if in include paths (override exclude)
	if f.matchesIncludePath(path) {
		return false
	}

	// Check if in exclude paths
	if f.matchesExcludePath(path) {
		return true
	}

	return false
}

// isExcludedIP checks if an IP is in the exclusion list.
func (f *Filter) isExcludedIP(ipStr string) bool {
	ip := net.ParseIP(ipStr)
	if ip == nil {
		return false
	}

	for _, network := range f.excludeIPs {
		if network.Contains(ip) {
			return true
		}
	}

	return false
}

// matchesExcludePath checks if a path matches any exclude pattern.
func (f *Filter) matchesExcludePath(path string) bool {
	// Normalize path
	path = filepath.Clean(path)

	for _, re := range f.excludePaths {
		if re.MatchString(path) {
			return true
		}
	}

	return false
}

// matchesIncludePath checks if a path matches any include pattern.
func (f *Filter) matchesIncludePath(path string) bool {
	path = filepath.Clean(path)

	for _, re := range f.includePaths {
		if re.MatchString(path) {
			return true
		}
	}

	return false
}

// UpdateExclusions updates the exclusion lists at runtime.
func (f *Filter) UpdateExclusions(cfg FilterConfig) {
	f.mu.Lock()
	defer f.mu.Unlock()

	// Re-initialize with new config
	f.excludeProcesses = make(map[string]bool)
	for _, p := range cfg.ExcludeProcesses {
		f.excludeProcesses[strings.ToLower(p)] = true
	}

	f.excludeRegistry = cfg.ExcludeRegistry

	if f.logger != nil {
		f.logger.Info("Filter exclusions updated")
	}
}

// Stats returns filter statistics.
func (f *Filter) Stats() FilterStats {
	f.mu.RLock()
	defer f.mu.RUnlock()

	ratio := float64(0)
	if f.totalEvents > 0 {
		ratio = float64(f.filteredEvents) / float64(f.totalEvents) * 100
	}

	return FilterStats{
		TotalEvents:    f.totalEvents,
		FilteredEvents: f.filteredEvents,
		PassedEvents:   f.totalEvents - f.filteredEvents,
		FilterRatio:    ratio,
	}
}

// FilterStats holds filter statistics.
type FilterStats struct {
	TotalEvents    uint64
	FilteredEvents uint64
	PassedEvents   uint64
	FilterRatio    float64 // Percentage filtered
}
