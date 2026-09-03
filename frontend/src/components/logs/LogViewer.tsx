import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, RefreshCw, Search } from 'lucide-react';
import { usePodLogs } from '../../api/hooks';
import type { ContainerInfo } from '../../types/k8s';

interface LogViewerProps {
  namespace: string;
  podName: string;
  containers: ContainerInfo[];
}

const TAIL_OPTIONS = [100, 500, 1000, 5000];
const MAX_STREAM_LINES = 10000;

function buildStreamUrl(namespace: string, podName: string, container: string, tailLines: number) {
  const params = new URLSearchParams();
  if (container) params.set('container', container);
  params.set('tail_lines', String(tailLines));
  return `/api/pods/${namespace}/${podName}/logs/stream?${params}`;
}

export function LogViewer({ namespace, podName, containers }: LogViewerProps) {
  const [container, setContainer] = useState('');
  const [tailLines, setTailLines] = useState(500);
  const [filter, setFilter] = useState('');
  const [following, setFollowing] = useState(false);
  const [streamLines, setStreamLines] = useState<string[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Until the user picks one, default to the first non-init container.
  const activeContainer =
    container || (containers.find(c => c.state !== 'init') ?? containers[0])?.name || '';

  const { data: logs, isLoading, isFetching, error, refetch } = usePodLogs(
    namespace,
    podName,
    activeContainer || undefined,
    tailLines
  );

  // Live tail via the SSE endpoint while "Follow" is enabled.
  useEffect(() => {
    if (!following) return;
    const source = new EventSource(buildStreamUrl(namespace, podName, activeContainer, tailLines));
    source.onmessage = event => {
      setStreamLines(prev => {
        const next = prev.concat(event.data as string);
        return next.length > MAX_STREAM_LINES ? next.slice(next.length - MAX_STREAM_LINES) : next;
      });
    };
    source.onerror = () => {
      source.close();
      setFollowing(false);
    };
    return () => source.close();
  }, [following, namespace, podName, activeContainer, tailLines]);

  const lines = useMemo(() => {
    const raw = following ? streamLines : (logs ?? '').split('\n');
    if (!filter) return raw;
    const needle = filter.toLowerCase();
    return raw.filter(line => line.toLowerCase().includes(needle));
  }, [following, streamLines, logs, filter]);

  useEffect(() => {
    if (following) bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [following, lines.length]);

  const toggleFollow = () => {
    setStreamLines([]);
    setFollowing(f => !f);
  };

  const handleDownload = () => {
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${podName}${activeContainer ? `-${activeContainer}` : ''}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectClass =
    'px-2 py-1 text-xs rounded border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900';
  const buttonClass =
    'flex items-center gap-1 px-2 py-1 text-xs rounded border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50';

  return (
    <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50">
        <select
          value={activeContainer}
          onChange={e => setContainer(e.target.value)}
          className={selectClass}
          aria-label="Container"
        >
          {containers.map(c => (
            <option key={c.name} value={c.name}>
              {c.name} ({c.state})
            </option>
          ))}
        </select>

        <select
          value={tailLines}
          onChange={e => setTailLines(Number(e.target.value))}
          className={selectClass}
          aria-label="Tail lines"
        >
          {TAIL_OPTIONS.map(n => (
            <option key={n} value={n}>
              last {n} lines
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-[10rem]">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <input
            type="text"
            value={filter}
            onChange={e => setFilter(e.target.value)}
            placeholder="Filter lines…"
            className="w-full pl-7 pr-2 py-1 text-xs rounded border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900"
          />
        </div>

        <button
          onClick={toggleFollow}
          className={buttonClass}
          title={following ? 'Stop following' : 'Follow live logs'}
        >
          {following ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          {following ? 'Stop' : 'Follow'}
        </button>
        <button
          onClick={() => refetch()}
          disabled={following || isFetching}
          className={buttonClass}
          title="Reload logs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </button>
        <button onClick={handleDownload} disabled={lines.length === 0} className={buttonClass} title="Download">
          <Download className="w-3.5 h-3.5" />
          Download
        </button>
      </div>

      <pre className="p-4 text-xs overflow-auto max-h-[70vh] font-mono leading-relaxed whitespace-pre-wrap break-all">
        {!following && isLoading && <span className="text-gray-500">Loading logs…</span>}
        {!following && error && (
          <span className="text-red-500">{error instanceof Error ? error.message : 'Failed to load logs'}</span>
        )}
        {!isLoading && !error && lines.length === 0 && (
          <span className="text-gray-500">{filter ? 'No lines match the filter.' : 'No log output.'}</span>
        )}
        {lines.map((line, i) => (
          <div key={i}>{line}</div>
        ))}
        <div ref={bottomRef} />
      </pre>
    </div>
  );
}
