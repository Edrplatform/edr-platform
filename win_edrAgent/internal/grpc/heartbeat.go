// Package grpcclient provides heartbeat mechanism for agent health reporting.
package grpcclient

import (
	"context"
	"runtime"
	"sync"
	"sync/atomic"
	"time"

	"github.com/edr-platform/win-agent/internal/config"
	"github.com/edr-platform/win-agent/internal/logging"
)

// HeartbeatStatus represents the current agent status.
type HeartbeatStatus string

const (
	StatusHealthy  HeartbeatStatus = "healthy"
	StatusDegraded HeartbeatStatus = "degraded"
	StatusCritical HeartbeatStatus = "critical"
	StatusUpdating HeartbeatStatus = "updating"
	StatusIsolated HeartbeatStatus = "isolated"
)

// Heartbeat manages periodic health reporting.
// The status field is protected by statusMu because SetStatus() can be
// called from any goroutine (e.g., isolation trigger, update trigger),
// while buildRequest() reads status from the heartbeat loop goroutine.
// Without the mutex, this is a data race on string assignment.
type Heartbeat struct {
	logger   *logging.Logger
	cfg      *config.Config
	interval time.Duration

	// State — guarded by statusMu for thread safety
	running  atomic.Bool
	status   HeartbeatStatus
	statusMu sync.RWMutex // protects status field

	// Metrics collectors
	getEventsGenerated func() uint64
	getEventsSent      func() uint64
	getQueueDepth      func() int

	// Heartbeat counters
	heartbeatsSent atomic.Uint64
	lastHeartbeat  time.Time
}

// HeartbeatRequest represents data sent in heartbeat.
type HeartbeatRequest struct {
	AgentID         string          `json:"agent_id"`
	Timestamp       time.Time       `json:"timestamp"`
	Status          HeartbeatStatus `json:"status"`
	Version         string          `json:"version"`
	Hostname        string          `json:"hostname"`
	CPUUsage        float64         `json:"cpu_usage"`
	MemoryUsedMB    uint64          `json:"memory_used_mb"`
	MemoryTotalMB   uint64          `json:"memory_total_mb"`
	EventsGenerated uint64          `json:"events_generated"`
	EventsSent      uint64          `json:"events_sent"`
	QueueDepth      int             `json:"queue_depth"`
	CertExpiresAt   int64           `json:"cert_expires_at,omitempty"`
}

// HeartbeatResponse represents server response.
type HeartbeatResponse struct {
	AckTimestamp          time.Time `json:"ack_timestamp"`
	ServerStatus          string    `json:"server_status"`
	HasPendingCommands    bool      `json:"has_pending_commands"`
	CertRenewalRequired   bool      `json:"cert_renewal_required"`
	ConfigUpdateAvailable bool      `json:"config_update_available"`
	RecommendedBatchSize  int       `json:"recommended_batch_size,omitempty"`
	RecommendedIntervalMs int       `json:"recommended_interval_ms,omitempty"`
}

// NewHeartbeat creates a new heartbeat manager.
func NewHeartbeat(cfg *config.Config, logger *logging.Logger) *Heartbeat {
	interval := cfg.Server.HeartbeatInterval
	if interval <= 0 {
		interval = 30 * time.Second
	}

	return &Heartbeat{
		logger:   logger,
		cfg:      cfg,
		interval: interval,
		status:   StatusHealthy,
	}
}

// SetMetricsCollectors sets the functions used to collect metrics.
func (h *Heartbeat) SetMetricsCollectors(
	eventsGenerated func() uint64,
	eventsSent func() uint64,
	queueDepth func() int,
) {
	h.getEventsGenerated = eventsGenerated
	h.getEventsSent = eventsSent
	h.getQueueDepth = queueDepth
}

// Start begins the heartbeat loop.
func (h *Heartbeat) Start(ctx context.Context, sendFunc func(*HeartbeatRequest) (*HeartbeatResponse, error)) {
	if h.running.Load() {
		return
	}

	h.running.Store(true)
	h.logger.Infof("Starting heartbeat (interval: %v)", h.interval)

	go h.heartbeatLoop(ctx, sendFunc)
}

// Stop stops the heartbeat.
func (h *Heartbeat) Stop() {
	h.running.Store(false)
	h.logger.Infof("Heartbeat stopped (sent: %d)", h.heartbeatsSent.Load())
}

// heartbeatLoop runs the periodic heartbeat.
func (h *Heartbeat) heartbeatLoop(ctx context.Context, sendFunc func(*HeartbeatRequest) (*HeartbeatResponse, error)) {
	ticker := time.NewTicker(h.interval)
	defer ticker.Stop()

	// Send initial heartbeat
	h.sendHeartbeat(sendFunc)

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if !h.running.Load() {
				return
			}
			h.sendHeartbeat(sendFunc)
		}
	}
}

// sendHeartbeat sends a single heartbeat.
func (h *Heartbeat) sendHeartbeat(sendFunc func(*HeartbeatRequest) (*HeartbeatResponse, error)) {
	req := h.buildRequest()

	resp, err := sendFunc(req)
	if err != nil {
		h.logger.Debugf("Heartbeat failed: %v", err)
		return
	}

	h.heartbeatsSent.Add(1)
	h.lastHeartbeat = time.Now()

	// Process response
	h.processResponse(resp)

	h.logger.Debugf("Heartbeat sent: status=%s events=%d/%d queue=%d",
		req.Status, req.EventsSent, req.EventsGenerated, req.QueueDepth)
}

// buildRequest creates a heartbeat request with current metrics.
func (h *Heartbeat) buildRequest() *HeartbeatRequest {
	var memStats runtime.MemStats
	runtime.ReadMemStats(&memStats)

	// Read status under RLock — concurrent with SetStatus() writes
	h.statusMu.RLock()
	currentStatus := h.status
	h.statusMu.RUnlock()

	req := &HeartbeatRequest{
		AgentID:       h.cfg.Agent.ID,
		Timestamp:     time.Now().UTC(),
		Status:        currentStatus,
		Version:       "1.0.0", // TODO: Get from build
		Hostname:      h.cfg.Agent.Hostname,
		MemoryUsedMB:  memStats.Alloc / 1024 / 1024,
		MemoryTotalMB: memStats.Sys / 1024 / 1024,
	}

	// Get metrics from collectors
	if h.getEventsGenerated != nil {
		req.EventsGenerated = h.getEventsGenerated()
	}
	if h.getEventsSent != nil {
		req.EventsSent = h.getEventsSent()
	}
	if h.getQueueDepth != nil {
		req.QueueDepth = h.getQueueDepth()
	}

	// Calculate status based on metrics
	req.Status = h.calculateStatus(req)

	return req
}

// calculateStatus determines agent status from metrics.
func (h *Heartbeat) calculateStatus(req *HeartbeatRequest) HeartbeatStatus {
	// Check for critical conditions
	if req.MemoryUsedMB > 500 {
		return StatusCritical
	}

	// Check for degraded conditions
	if req.QueueDepth > 1000 {
		return StatusDegraded
	}
	if req.CPUUsage > 50 {
		return StatusDegraded
	}

	return StatusHealthy
}

// processResponse handles the server's heartbeat response.
func (h *Heartbeat) processResponse(resp *HeartbeatResponse) {
	if resp == nil {
		return
	}

	// Handle pending commands
	if resp.HasPendingCommands {
		h.logger.Debug("Server has pending commands")
		// TODO: Trigger command fetch
	}

	// Handle certificate renewal
	if resp.CertRenewalRequired {
		h.logger.Warn("Certificate renewal required")
		// TODO: Trigger certificate renewal
	}

	// Handle config update
	if resp.ConfigUpdateAvailable {
		h.logger.Info("Configuration update available")
		// TODO: Trigger config fetch
	}

	// Handle rate adjustment
	if resp.RecommendedBatchSize > 0 {
		h.logger.Infof("Server recommends batch size: %d", resp.RecommendedBatchSize)
		// TODO: Apply to batcher
	}
}

// SetStatus manually sets the agent status.
// Thread-safe: uses RWMutex because this can be called from any goroutine
// (e.g., main thread responding to an isolation command) while the heartbeat
// loop goroutine reads the status in buildRequest().
func (h *Heartbeat) SetStatus(status HeartbeatStatus) {
	h.statusMu.Lock()
	h.status = status
	h.statusMu.Unlock()
	h.logger.Infof("Agent status changed: %s", status)
}

// GetLastHeartbeat returns time of last successful heartbeat.
func (h *Heartbeat) GetLastHeartbeat() time.Time {
	return h.lastHeartbeat
}

// Stats returns heartbeat statistics.
func (h *Heartbeat) Stats() HeartbeatStats {
	h.statusMu.RLock()
	currentStatus := h.status
	h.statusMu.RUnlock()

	return HeartbeatStats{
		Running:        h.running.Load(),
		HeartbeatsSent: h.heartbeatsSent.Load(),
		LastHeartbeat:  h.lastHeartbeat,
		CurrentStatus:  currentStatus,
	}
}

// HeartbeatStats holds heartbeat statistics.
type HeartbeatStats struct {
	Running        bool
	HeartbeatsSent uint64
	LastHeartbeat  time.Time
	CurrentStatus  HeartbeatStatus
}
