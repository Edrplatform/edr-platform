import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
    Search, Filter, Monitor, Wifi, WifiOff, AlertTriangle, ChevronDown,
    Play, Shield, FileX, Folder, RefreshCw, X, Check, Clock, Loader2, Power
} from 'lucide-react';
import {
    agentsApi,
    type Agent,
    type CommandType,
    type CommandRequest
} from '../api/client';
import { Modal, useToast, SkeletonTable } from '../components';

// Command definitions
const COMMAND_DEFINITIONS: Record<CommandType, { label: string; icon: typeof Play; description: string; color: string }> = {
    kill_process: { label: 'Kill Process', icon: X, description: 'Terminate a running process', color: 'text-red-500' },
    quarantine_file: { label: 'Quarantine File', icon: FileX, description: 'Move file to quarantine', color: 'text-orange-500' },
    collect_logs: { label: 'Collect Logs', icon: Folder, description: 'Gather forensic logs', color: 'text-blue-500' },
    update_policy: { label: 'Update Policy', icon: Shield, description: 'Apply new security policy', color: 'text-indigo-500' },
    restart_agent: { label: 'Restart Agent', icon: RefreshCw, description: 'Restart EDR agent service', color: 'text-amber-500' },
    restart_machine: { label: 'Restart Machine', icon: RefreshCw, description: 'Reboot the endpoint machine (OS-level restart)', color: 'text-red-500' },
    shutdown_machine: { label: 'Shutdown Machine', icon: Power, description: 'Power off the endpoint machine (OS-level shutdown)', color: 'text-red-700' },
    isolate_network: { label: 'Isolate Network', icon: WifiOff, description: 'Block all network traffic', color: 'text-red-600' },
    restore_network: { label: 'Restore Network', icon: Wifi, description: 'Restore network connectivity', color: 'text-green-500' },
    scan_file: { label: 'Scan File', icon: Search, description: 'Scan a specific file', color: 'text-purple-500' },
    scan_memory: { label: 'Scan Memory', icon: Monitor, description: 'Perform memory analysis', color: 'text-cyan-500' },
    custom: { label: 'Custom Command', icon: Play, description: 'Execute custom command', color: 'text-gray-500' },
};

// Status badge component
function StatusBadge({ status }: { status: Agent['status'] }) {
    const config = {
        online: { label: 'Online', color: 'badge-online', icon: Wifi },
        offline: { label: 'Offline', color: 'badge-offline', icon: WifiOff },
        degraded: { label: 'Degraded', color: 'badge-degraded', icon: AlertTriangle },
        pending: { label: 'Pending', color: 'badge-warning', icon: Clock },
        suspended: { label: 'Suspended', color: 'badge-danger', icon: X },
    };

    const { label, color, icon: Icon } = config[status] || config.offline;

    return (
        <span className={`badge ${color} flex items-center gap-1`}>
            <Icon className="w-3 h-3" />
            {label}
        </span>
    );
}

// Health Score Bar
function HealthScoreBar({ score }: { score: number }) {
    const getColor = () => {
        if (score >= 80) return 'bg-green-500';
        if (score >= 60) return 'bg-amber-500';
        return 'bg-red-500';
    };

    return (
        <div className="flex items-center gap-2">
            <div className="health-bar w-16">
                <div
                    className={`health-bar-fill ${getColor()}`}
                    style={{ width: `${Math.min(100, Math.max(0, score))}%` }}
                />
            </div>
            <span className="text-sm text-gray-600 dark:text-gray-300">{score.toFixed(0)}%</span>
        </div>
    );
}

// OS Icon
function OSIcon({ os }: { os: string }) {
    const icons: Record<string, string> = {
        windows: '🖥️',
        linux: '🐧',
        macos: '🍎',
    };
    return <span className="text-lg">{icons[os?.toLowerCase()] || '💻'}</span>;
}

// Quick Actions Dropdown — uses React Portal to escape all overflow clipping
function QuickActionsDropdown({
    agent,
    onCommand
}: {
    agent: Agent;
    onCommand: (command: CommandType) => void;
}) {
    const [isOpen, setIsOpen] = useState(false);
    const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
    const btnRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const effectiveStatus = getEffectiveStatus(agent);

    const availableCommands: CommandType[] = [
        'isolate_network',
        'restore_network',
        'kill_process',
        'quarantine_file',
        'collect_logs',
        'scan_memory',
        'restart_agent',
        'restart_machine',
        'shutdown_machine',
    ];

    const handleToggle = () => {
        if (!isOpen && btnRef.current) {
            const rect = btnRef.current.getBoundingClientRect();
            setMenuPos({
                top: rect.bottom + 4,
                left: Math.max(8, rect.right - 224), // 224px = w-56
            });
        }
        setIsOpen(!isOpen);
    };

    // Close on scroll OUTSIDE the dropdown menu (page scroll = misalignment)
    useEffect(() => {
        if (!isOpen) return;
        const handleScroll = (e: Event) => {
            // Allow scrolling inside the dropdown menu itself
            if (menuRef.current && menuRef.current.contains(e.target as Node)) {
                return;
            }
            setIsOpen(false);
        };
        window.addEventListener('scroll', handleScroll, true);
        return () => window.removeEventListener('scroll', handleScroll, true);
    }, [isOpen]);

    const menuContent = isOpen
        ? createPortal(
            <>
                {/* Backdrop */}
                <div
                    style={{ position: 'fixed', inset: 0, zIndex: 9998 }}
                    onClick={() => setIsOpen(false)}
                />

                {/* Menu — rendered on document.body via portal */}
                <div
                    ref={menuRef}
                    style={{
                        position: 'fixed',
                        top: menuPos.top,
                        left: menuPos.left,
                        zIndex: 9999,
                        width: 224,
                    }}
                    className="bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 py-1 max-h-80 overflow-y-auto"
                >
                    {availableCommands.map((cmd) => {
                        const def = COMMAND_DEFINITIONS[cmd];
                        const isDisabled =
                            effectiveStatus === 'offline' && cmd !== 'restore_network';
                        return (
                            <button
                                key={cmd}
                                onClick={() => {
                                    setIsOpen(false);
                                    onCommand(cmd);
                                }}
                                disabled={isDisabled}
                                className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                            >
                                <def.icon className={`w-4 h-4 flex-shrink-0 ${def.color}`} />
                                <div className="min-w-0">
                                    <p className="text-sm font-medium text-gray-900 dark:text-white">
                                        {def.label}
                                    </p>
                                    <p className="text-xs text-gray-500 dark:text-gray-400">
                                        {def.description}
                                    </p>
                                </div>
                            </button>
                        );
                    })}
                </div>
            </>,
            document.body,
        )
        : null;

    return (
        <>
            <button
                ref={btnRef}
                onClick={handleToggle}
                className="btn btn-secondary flex items-center gap-1 text-sm py-1.5 px-3"
            >
                Actions
                <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            {menuContent}
        </>
    );
}

// Command Execution Modal
function CommandExecutionModal({
    isOpen,
    onClose,
    agent,
    commandType,
}: {
    isOpen: boolean;
    onClose: () => void;
    agent: Agent | null;
    commandType: CommandType | null;
}) {
    const queryClient = useQueryClient();
    const { showToast } = useToast();
    const [parameters, setParameters] = useState<Record<string, string>>({});
    const [status, setStatus] = useState<'idle' | 'executing' | 'completed' | 'failed'>('idle');

    const executeMutation = useMutation({
        mutationFn: async ({ agentId, command }: { agentId: string; command: CommandRequest }) => {
            return agentsApi.executeCommand(agentId, command);
        },
        onSuccess: (data) => {
            setStatus('completed');
            showToast(`Command queued successfully (ID: ${data.command_id})`, 'success');
            queryClient.invalidateQueries({ queryKey: ['agents'] });
        },
        onError: (error: Error) => {
            setStatus('failed');
            showToast(`Command failed: ${error.message}`, 'error');
        },
    });

    const handleExecute = () => {
        if (!agent || !commandType) return;

        setStatus('executing');
        executeMutation.mutate({
            agentId: agent.id,
            command: {
                command_type: commandType,
                parameters,
                timeout: 300,
            },
        });
    };

    const handleClose = () => {
        setStatus('idle');
        setParameters({});
        onClose();
    };

    if (!agent || !commandType) return null;

    const cmdDef = COMMAND_DEFINITIONS[commandType];

    // Parameter fields based on command type
    const renderParameterFields = () => {
        switch (commandType) {
            case 'kill_process':
                return (
                    <div className="space-y-3">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                Process ID (PID)
                            </label>
                            <input
                                type="text"
                                className="input"
                                placeholder="e.g., 1234"
                                value={parameters.pid || ''}
                                onChange={(e) => setParameters({ ...parameters, pid: e.target.value })}
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                Process Name (optional)
                            </label>
                            <input
                                type="text"
                                className="input"
                                placeholder="e.g., malware.exe"
                                value={parameters.process_name || ''}
                                onChange={(e) => setParameters({ ...parameters, process_name: e.target.value })}
                            />
                        </div>
                    </div>
                );

            case 'quarantine_file':
                return (
                    <div className="space-y-3">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                File Path
                            </label>
                            <input
                                type="text"
                                className="input"
                                placeholder="C:\Users\...\malware.exe"
                                value={parameters.file_path || ''}
                                onChange={(e) => setParameters({ ...parameters, file_path: e.target.value })}
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                SHA256 Hash (optional)
                            </label>
                            <input
                                type="text"
                                className="input font-mono text-xs"
                                placeholder="abc123..."
                                value={parameters.hash_sha256 || ''}
                                onChange={(e) => setParameters({ ...parameters, hash_sha256: e.target.value })}
                            />
                        </div>
                    </div>
                );

            case 'isolate_network':
                return (
                    <div className="space-y-3">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                Allow List (comma-separated IPs/domains)
                            </label>
                            <input
                                type="text"
                                className="input"
                                placeholder="10.0.0.1, management-server.local"
                                value={parameters.allow_list || ''}
                                onChange={(e) => setParameters({ ...parameters, allow_list: e.target.value })}
                            />
                            <p className="text-xs text-gray-500 mt-1">
                                Device will only communicate with these addresses
                            </p>
                        </div>
                    </div>
                );

            case 'collect_logs':
                return (
                    <div className="space-y-3">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                Log Types
                            </label>
                            <div className="flex flex-wrap gap-2">
                                {['security', 'sysmon', 'application', 'powershell'].map((type) => (
                                    <label key={type} className="flex items-center gap-1.5">
                                        <input
                                            type="checkbox"
                                            checked={(parameters.log_types || '').includes(type)}
                                            onChange={(e) => {
                                                const current = (parameters.log_types || '').split(',').filter(Boolean);
                                                const updated = e.target.checked
                                                    ? [...current, type]
                                                    : current.filter(t => t !== type);
                                                setParameters({ ...parameters, log_types: updated.join(',') });
                                            }}
                                            className="rounded"
                                        />
                                        <span className="text-sm capitalize">{type}</span>
                                    </label>
                                ))}
                            </div>
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                                Time Range
                            </label>
                            <select
                                className="input"
                                value={parameters.time_range || '24h'}
                                onChange={(e) => setParameters({ ...parameters, time_range: e.target.value })}
                            >
                                <option value="1h">Last 1 hour</option>
                                <option value="6h">Last 6 hours</option>
                                <option value="24h">Last 24 hours</option>
                                <option value="7d">Last 7 days</option>
                            </select>
                        </div>
                    </div>
                );

            case 'scan_file':
                return (
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                            File Path to Scan
                        </label>
                        <input
                            type="text"
                            className="input"
                            placeholder="C:\Users\...\suspicious.exe"
                            value={parameters.file_path || ''}
                            onChange={(e) => setParameters({ ...parameters, file_path: e.target.value })}
                        />
                    </div>
                );

            default:
                return (
                    <p className="text-sm text-gray-500">
                        No additional parameters required for this command.
                    </p>
                );
        }
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={handleClose}
            title={`${cmdDef.label} - ${agent.hostname}`}
            size="md"
        >
            <div className="space-y-4">
                {/* Status indicator */}
                {status !== 'idle' && (
                    <div className={`p-3 rounded-lg flex items-center gap-3 ${status === 'executing' ? 'bg-blue-50 dark:bg-blue-900/20' :
                        status === 'completed' ? 'bg-green-50 dark:bg-green-900/20' :
                            'bg-red-50 dark:bg-red-900/20'
                        }`}>
                        {status === 'executing' && <Loader2 className="w-5 h-5 text-blue-500 animate-spin" />}
                        {status === 'completed' && <Check className="w-5 h-5 text-green-500" />}
                        {status === 'failed' && <X className="w-5 h-5 text-red-500" />}
                        <span className="text-sm font-medium">
                            {status === 'executing' && 'Executing command...'}
                            {status === 'completed' && 'Command queued successfully'}
                            {status === 'failed' && 'Command failed'}
                        </span>
                    </div>
                )}

                {/* Target info */}
                <div className="p-3 bg-gray-50 dark:bg-gray-900/50 rounded-lg">
                    <div className="flex items-center gap-3">
                        <OSIcon os={agent.os_type} />
                        <div>
                            <p className="font-medium text-gray-900 dark:text-white">{agent.hostname}</p>
                            <p className="text-xs text-gray-500">{agent.os_version}</p>
                        </div>
                        <StatusBadge status={agent.status} />
                    </div>
                </div>

                {/* Command description */}
                <div className="flex items-start gap-3 p-3 border border-gray-200 dark:border-gray-700 rounded-lg">
                    <cmdDef.icon className={`w-5 h-5 mt-0.5 ${cmdDef.color}`} />
                    <div>
                        <p className="font-medium text-gray-900 dark:text-white">{cmdDef.label}</p>
                        <p className="text-sm text-gray-500">{cmdDef.description}</p>
                    </div>
                </div>

                {/* Parameters */}
                {status === 'idle' && renderParameterFields()}

                {/* Actions */}
                <div className="flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
                    <button onClick={handleClose} className="btn btn-secondary">
                        {status === 'idle' ? 'Cancel' : 'Close'}
                    </button>
                    {status === 'idle' && (
                        <button
                            onClick={handleExecute}
                            disabled={executeMutation.isPending}
                            className="btn btn-primary flex items-center gap-2"
                        >
                            {executeMutation.isPending ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <Play className="w-4 h-4" />
                            )}
                            Execute
                        </button>
                    )}
                </div>
            </div>
        </Modal>
    );
}

// Format relative time
function formatRelativeTime(timestamp: string) {
    const diff = Date.now() - new Date(timestamp).getTime();
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
}

// STALE THRESHOLD: 5 minutes in milliseconds
const STALE_THRESHOLD_MS = 5 * 60 * 1000;

/**
 * Computes the effective agent status by cross-checking last_seen.
 * If the raw status is 'online' but last_seen > 5 min ago, return 'offline'.
 * This is a frontend safety net — the backend sweeper does the same server-side.
 */
function getEffectiveStatus(agent: Agent): Agent['status'] {
    if (agent.status === 'online' || agent.status === 'degraded') {
        const elapsed = Date.now() - new Date(agent.last_seen).getTime();
        if (elapsed > STALE_THRESHOLD_MS) {
            return 'offline';
        }
    }
    return agent.status;
}

// Main Endpoints Page
export default function Endpoints() {
    const queryClient = useQueryClient();
    useToast(); // Toast is used inside mutations
    const [selectedAgent, setSelectedAgent] = useState<Agent | null>(null);
    const [selectedCommand, setSelectedCommand] = useState<CommandType | null>(null);
    const [filters, setFilters] = useState({
        status: '',
        os_type: '',
        search: '',
    });

    // Fetch agents
    const { data, isLoading, error } = useQuery({
        queryKey: ['agents', filters],
        queryFn: () => agentsApi.list({
            limit: 50,
            status: filters.status || undefined,
            os_type: filters.os_type || undefined,
            search: filters.search || undefined,
            sort_by: 'health_score',
            sort_order: 'desc',
        }),
        refetchInterval: 30000, // Refresh every 30 seconds
    });

    const agents = data?.data || [];
    const total = data?.pagination?.total || 0;

    const handleCommand = (agent: Agent, command: CommandType) => {
        setSelectedAgent(agent);
        setSelectedCommand(command);
    };

    if (error) {
        return (
            <div className="card text-center py-12">
                <WifiOff className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">
                    Connection Manager Unavailable
                </h3>
                <p className="text-gray-500 mb-4">
                    Unable to connect to the Connection Manager service.
                </p>
                <button
                    onClick={() => queryClient.invalidateQueries({ queryKey: ['agents'] })}
                    className="btn btn-primary"
                >
                    <RefreshCw className="w-4 h-4 mr-2" />
                    Retry
                </button>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between">
                <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Endpoints</h1>
                {agents.length > 0 && (() => {
                    // Recompute stats from agent list using effective status
                    let onlineCount = 0, offlineCount = 0, degradedCount = 0;
                    agents.forEach((a) => {
                        const eff = getEffectiveStatus(a);
                        if (eff === 'online') onlineCount++;
                        else if (eff === 'degraded') degradedCount++;
                        else offlineCount++;
                    });
                    return (
                        <div className="flex items-center gap-4 text-sm">
                            <span className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-green-500" />
                                {onlineCount} Online
                            </span>
                            <span className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-gray-400" />
                                {offlineCount} Offline
                            </span>
                            <span className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-amber-500" />
                                {degradedCount} Degraded
                            </span>
                        </div>
                    );
                })()}
            </div>

            {/* Filters */}
            <div className="card">
                <div className="flex flex-wrap gap-4">
                    <div className="flex items-center gap-2">
                        <Filter className="w-4 h-4 text-gray-400" />
                        <select
                            value={filters.status}
                            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
                            className="input w-36"
                        >
                            <option value="">All Status</option>
                            <option value="online">Online</option>
                            <option value="offline">Offline</option>
                            <option value="degraded">Degraded</option>
                            <option value="pending">Pending</option>
                        </select>
                    </div>
                    <select
                        value={filters.os_type}
                        onChange={(e) => setFilters({ ...filters, os_type: e.target.value })}
                        className="input w-36"
                    >
                        <option value="">All OS Types</option>
                        <option value="windows">Windows</option>
                        <option value="linux">Linux</option>
                        <option value="macos">macOS</option>
                    </select>
                    <div className="flex-1 flex items-center gap-2">
                        <Search className="w-4 h-4 text-gray-400" />
                        <input
                            type="text"
                            placeholder="Search by hostname..."
                            value={filters.search}
                            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                            className="input"
                        />
                    </div>
                </div>
            </div>

            {/* Agents Table */}
            <div className="card p-0">
                {isLoading ? (
                    <div className="p-4">
                        <SkeletonTable rows={8} columns={7} />
                    </div>
                ) : agents.length === 0 ? (
                    <div className="text-center py-12">
                        <Monitor className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                        <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">
                            No Endpoints Found
                        </h3>
                        <p className="text-gray-500">
                            {filters.search || filters.status || filters.os_type
                                ? 'Try adjusting your filters'
                                : 'No agents have registered yet'}
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="table">
                            <thead className="bg-gray-50 dark:bg-gray-800">
                                <tr>
                                    <th>Hostname</th>
                                    <th>Status</th>
                                    <th>OS</th>
                                    <th>Version</th>
                                    <th>Health</th>
                                    <th>Last Seen</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                                {agents.map((agent) => (
                                    <tr
                                        key={agent.id}
                                        className="hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                                    >
                                        <td>
                                            <div className="flex items-center gap-2">
                                                <OSIcon os={agent.os_type} />
                                                <div>
                                                    <p className="font-medium text-gray-900 dark:text-white">
                                                        {agent.hostname}
                                                    </p>
                                                    <p className="text-xs text-gray-500">
                                                        {agent.ip_addresses?.[0] || agent.id.slice(0, 8)}
                                                    </p>
                                                </div>
                                            </div>
                                        </td>
                                        <td>
                                            <StatusBadge status={getEffectiveStatus(agent)} />
                                        </td>
                                        <td className="text-sm text-gray-600 dark:text-gray-300">
                                            {agent.os_version || agent.os_type}
                                        </td>
                                        <td className="text-sm text-gray-600 dark:text-gray-300">
                                            v{agent.agent_version}
                                        </td>
                                        <td>
                                            <HealthScoreBar score={agent.health_score} />
                                        </td>
                                        <td className="text-sm text-gray-500">
                                            <span title={new Date(agent.last_seen).toLocaleString()}>
                                                {formatRelativeTime(agent.last_seen)}
                                            </span>
                                        </td>
                                        <td>
                                            <QuickActionsDropdown
                                                agent={agent}
                                                onCommand={(cmd) => handleCommand(agent, cmd)}
                                            />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {/* Footer with count */}
                <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 text-sm text-gray-500">
                    Showing {agents.length} of {total} endpoints
                </div>
            </div>

            {/* Command Execution Modal */}
            <CommandExecutionModal
                isOpen={!!selectedAgent && !!selectedCommand}
                onClose={() => {
                    setSelectedAgent(null);
                    setSelectedCommand(null);
                }}
                agent={selectedAgent}
                commandType={selectedCommand}
            />
        </div>
    );
}
