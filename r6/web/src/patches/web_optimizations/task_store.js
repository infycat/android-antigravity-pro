/**
 * patches/web_optimizations/task_store.js
 *
 * Feature #15: Event-Driven TaskState Store, Replay, Honest Disconnect/Cancel Projection,
 * and 1-Line Collapsible Tool Summaries with Lazy Detail Loading.
 *
 * Exports window.__agyTaskStore and module.exports.
 */
function __agyInitTaskStore() {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : {});

  var STREAM_ABORTED_MSG = 'Stream aborted (core cancellation unconfirmed)';
  var MAX_EVENT_LOG = 200;

  var STEP_STATUS_NAMES = {
    0: 'UNSPECIFIED',
    1: 'PENDING',
    2: 'RUNNING',
    3: 'DONE',
    4: 'INVALID',
    5: 'CLEARED',
    6: 'CANCELED',
    7: 'ERROR',
    8: 'GENERATING',
    9: 'WAITING',
    11: 'QUEUED',
    12: 'INTERRUPTED'
  };

  var STEP_RANK = {
    UNSPECIFIED: 0,
    PENDING: 1,
    QUEUED: 1,
    GENERATING: 2,
    RUNNING: 3,
    // Waiting and running are reversible within an active tool lifecycle.
    WAITING: 3,
    DONE: 4,
    ERROR: 4,
    CANCELED: 4,
    INTERRUPTED: 4,
    INVALID: 4,
    CLEARED: 4
  };

  var RUN_STATUS_NAMES = {
    0: 'UNSPECIFIED',
    1: 'IDLE',
    2: 'RUNNING',
    3: 'CANCELING',
    4: 'BUSY'
  };

  var TERMINATION_NAMES = {
    0: 'UNSPECIFIED',
    1: 'ERROR',
    2: 'USER_CANCELED',
    3: 'MAX_INVOCATIONS',
    4: 'NO_TOOL_CALL'
  };

  var STEP_TYPE_NAMES = {
    5: 'code_action',
    6: 'git_commit',
    7: 'grep_search',
    8: 'view_file',
    9: 'list_directory',
    13: 'view_code_item',
    14: 'user_input',
    15: 'planner_response',
    17: 'error_message',
    21: 'run_command',
    23: 'checkpoint',
    25: 'find',
    28: 'command_status',
    32: 'view_content_chunk',
    33: 'search_web',
    38: 'mcp_tool',
    47: 'view_file_outline',
    53: 'lint_diff',
    73: 'code_search',
    81: 'task_boundary',
    82: 'notify_user',
    85: 'browser_subagent',
    86: 'file_change',
    87: 'move',
    92: 'delete_directory',
    100: 'send_command_input',
    102: 'wait',
    112: 'shell_exec',
    126: 'edit_notebook',
    127: 'invoke_subagent',
    129: 'read_notebook',
    132: 'generic',
    138: 'ask_question'
  };

  function t(en, zhHant) {
    try {
      var i18n = root.__agI18n;
      if (i18n && typeof i18n.t === 'function') return i18n.t(en, zhHant);
    } catch (_) {}
    return en;
  }

  function normalizeStepStatus(raw) {
    if (typeof raw === 'number' && STEP_STATUS_NAMES[raw]) return STEP_STATUS_NAMES[raw];
    var s = String(raw || '').trim().toUpperCase().replace(/^CORTEX_STEP_STATUS_/, '');
    if (STEP_RANK[s] !== undefined) return s;
    return 'UNSPECIFIED';
  }

  function normalizeRunStatus(raw) {
    if (typeof raw === 'number' && RUN_STATUS_NAMES[raw]) return RUN_STATUS_NAMES[raw];
    var s = String(raw || '').trim().toUpperCase().replace(/^CASCADE_RUN_STATUS_/, '');
    if (s === 'IDLE' || s === 'RUNNING' || s === 'CANCELING' || s === 'BUSY' || s === 'UNSPECIFIED') {
      return s;
    }
    return 'UNSPECIFIED';
  }

  function normalizeTerminationReason(raw) {
    if (typeof raw === 'number' && TERMINATION_NAMES[raw]) return TERMINATION_NAMES[raw];
    return String(raw || '').trim().toUpperCase().replace(/^EXECUTOR_TERMINATION_REASON_/, '') || 'UNSPECIFIED';
  }

  function parseTimestampMs(ts) {
    if (typeof ts === 'number') return Number.isFinite(ts) ? ts : null;
    if (typeof ts === 'string') {
      var p = Date.parse(ts);
      return Number.isFinite(p) ? p : null;
    }
    if (ts && typeof ts === 'object' && ts.seconds !== undefined) {
      var sec = Number(ts.seconds) || 0;
      var nanos = Number(ts.nanos) || 0;
      return sec * 1000 + Math.floor(nanos / 1e6);
    }
    return null;
  }

  function formatDuration(ms) {
    if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return '';
    if (ms < 1000) return Math.round(ms) + 'ms';
    return (ms / 1000).toFixed(1) + 's';
  }

  function resolveToolName(rawStep) {
    if (!rawStep || typeof rawStep !== 'object') return 'step';
    var meta = rawStep.metadata || {};
    var tcName = meta.toolCall && meta.toolCall.name ? String(meta.toolCall.name).trim() : '';
    if (rawStep.mcpTool || (rawStep.type === 38 || rawStep.type === 'MCP_TOOL')) {
      var srv = rawStep.mcpTool && rawStep.mcpTool.serverName ? String(rawStep.mcpTool.serverName) : '';
      var fn = (rawStep.mcpTool && rawStep.mcpTool.toolCall && rawStep.mcpTool.toolCall.name) || tcName || 'tool';
      return srv ? ('mcp:' + srv + '/' + fn) : ('mcp:' + fn);
    }
    if (tcName) {
      if (/^(replace_file_content|multi_replace_file_content|write_to_file)$/i.test(tcName)) return 'code_action';
      if (/^run_command$/i.test(tcName)) return 'run_command';
      if (/^view_file$/i.test(tcName)) return 'view_file';
      if (/^list_dir$/i.test(tcName)) return 'list_directory';
      return tcName;
    }
    if (rawStep.runCommand || rawStep.shellExec) return 'run_command';
    if (rawStep.codeAction || rawStep.fileEdit || rawStep.fileChange) return 'code_action';
    if (rawStep.readFile || rawStep.viewFile) return 'view_file';
    if (rawStep.grepSearch || rawStep.codeSearch) return 'grep_search';
    if (typeof rawStep.type === 'number' && STEP_TYPE_NAMES[rawStep.type]) return STEP_TYPE_NAMES[rawStep.type];
    if (typeof rawStep.type === 'string' && rawStep.type) {
      return rawStep.type.toLowerCase().replace(/^cortex_step_type_/, '');
    }
    return 'step';
  }

  function extractChangedFilesCount(rawStep) {
    if (!rawStep || typeof rawStep !== 'object') return 0;
    var paths = Object.create(null);
    function addPath(p) {
      if (p && typeof p === 'string') paths[p.trim()] = true;
    }
    if (rawStep.fileEdit && rawStep.fileEdit.path) addPath(rawStep.fileEdit.path);
    if (rawStep.fileChange && rawStep.fileChange.path) addPath(rawStep.fileChange.path);
    if (rawStep.codeAction) {
      var ca = rawStep.codeAction;
      if (ca.path) addPath(ca.path);
      if (ca.actionSpec && ca.actionSpec.createFile && ca.actionSpec.createFile.path) addPath(ca.actionSpec.createFile.path);
      if (ca.actionSpec && ca.actionSpec.editFile && ca.actionSpec.editFile.path) addPath(ca.actionSpec.editFile.path);
      if (Array.isArray(ca.filePaths)) ca.filePaths.forEach(addPath);
    }
    if (Array.isArray(rawStep.changedFiles)) {
      rawStep.changedFiles.forEach(function (f) {
        addPath(typeof f === 'string' ? f : (f && (f.path || f.uri)));
      });
    }
    var count = Object.keys(paths).length;
    if (count === 0 && rawStep.diffStats && Number(rawStep.diffStats.filesChanged) > 0) {
      return Number(rawStep.diffStats.filesChanged);
    }
    if (count === 0 && (rawStep.codeAction || rawStep.fileEdit || rawStep.fileChange)) {
      var stats = (rawStep.fileEdit && rawStep.fileEdit.diffStats) || (rawStep.codeAction && rawStep.codeAction.diffStats);
      if (stats && (Number(stats.additions) > 0 || Number(stats.deletions) > 0)) return 1;
    }
    return count;
  }

  function extractExitCode(rawStep) {
    var rc = rawStep && (rawStep.runCommand || rawStep.shellExec);
    if (!rc || typeof rc !== 'object') return null;
    if (rc.exitCodeUnknown) return null;
    if (rc.exitCode === undefined || rc.exitCode === null) return null;
    var n = Number(rc.exitCode);
    return Number.isFinite(n) ? n : null;
  }

  function defaultDetailLoader(rawStep) {
    if (!rawStep || typeof rawStep !== 'object') return '';
    var rc = rawStep.runCommand || rawStep.shellExec;
    if (rc) {
      var cmd = rc.commandLine || rc.command || '';
      var out = rc.output || rc.combinedOutput || rc.stdout || '';
      if (Array.isArray(rc.trustedCliControlOutputs) && !out) {
        out = rc.trustedCliControlOutputs.join('\n');
      }
      var lines = [];
      if (cmd) lines.push('$ ' + cmd);
      if (out) lines.push(String(out));
      return lines.join('\n');
    }
    if (rawStep.fileEdit && rawStep.fileEdit.diff) {
      return typeof rawStep.fileEdit.diff === 'string'
        ? rawStep.fileEdit.diff
        : JSON.stringify(rawStep.fileEdit.diff, null, 2);
    }
    if (rawStep.mcpTool && rawStep.mcpTool.resultString) {
      return String(rawStep.mcpTool.resultString);
    }
    if (rawStep.errorMessage && rawStep.errorMessage.error) {
      return String(rawStep.errorMessage.error.userErrorMessage || rawStep.errorMessage.error.message || '');
    }
    if (rawStep.metadata && rawStep.metadata.toolCall && rawStep.metadata.toolCall.argumentsJson) {
      return String(rawStep.metadata.toolCall.argumentsJson);
    }
    return '';
  }

  function summarizeStep(rawStep, opts) {
    opts = opts || {};
    var step = rawStep && typeof rawStep === 'object' ? rawStep : {};
    var meta = step.metadata && typeof step.metadata === 'object' ? step.metadata : {};
    var stepIndex = (step.sourceTrajectoryStepInfo && step.sourceTrajectoryStepInfo.stepIndex !== undefined)
      ? Number(step.sourceTrajectoryStepInfo.stepIndex)
      : (step.stepIndex !== undefined ? Number(step.stepIndex) : (opts.index !== undefined ? Number(opts.index) : 0));
    var status = normalizeStepStatus(step.status);
    var toolName = resolveToolName(step);
    var changedFilesCount = extractChangedFilesCount(step);
    var createdMs = parseTimestampMs(meta.createdAt || step.createdAt);
    var completedMs = parseTimestampMs(meta.completedAt || step.completedAt);
    var durationMs = (createdMs !== null && completedMs !== null && completedMs >= createdMs)
      ? (completedMs - createdMs)
      : null;
    var exitCode = extractExitCode(step);
    var transitions = meta.internalMetadata && meta.internalMetadata.statusTransitions || [];
    var waitMs = 0;
    for (var ti = 0; ti + 1 < transitions.length; ti++) {
      if (normalizeStepStatus(transitions[ti].updatedStatus) !== 'WAITING') continue;
      var beginWait = parseTimestampMs(transitions[ti].timestamp), endWait = parseTimestampMs(transitions[ti + 1].timestamp);
      if (beginWait !== null && endWait !== null && endWait >= beginWait) waitMs += endWait - beginWait;
    }
    var waitReason = status === 'WAITING' && step.requestedInteraction && step.requestedInteraction.permission ? 'permission' : '';
    var hasCommandResult = Boolean(step.runCommand || step.shellExec);
    var command = step.runCommand || step.shellExec || {};
    var masksFailure = /\|\|\s*(?:true\b|:|exit\s+0\b)/.test(String(command.commandLine || command.command || ''));

    var parts = [toolName];
    if (changedFilesCount > 0) parts.push(changedFilesCount + (changedFilesCount === 1 ? ' file' : ' files'));
    if (exitCode !== null) parts.push('exit ' + exitCode);
    else if (hasCommandResult && (step.status === 3 || normalizeStepStatus(step.status) === 'DONE')) parts.push('exit unknown');
    var durText = formatDuration(durationMs);
    if (durText) parts.push(durText);
    if (waitMs > 0) parts.push(t('waiting ', '等待 ') + formatDuration(waitMs));
    if (waitReason === 'permission') parts.push(t('Permission confirmation required', '等待權限確認'));

    var customLoader = typeof opts.detailLoader === 'function'
      ? opts.detailLoader
      : (typeof step.detailLoader === 'function' ? step.detailLoader : null);

    return {
      stepIndex: stepIndex,
      status: status,
      toolName: toolName,
      changedFilesCount: changedFilesCount,
      durationMs: durationMs,
      exitCode: exitCode,
      isCommand: hasCommandResult,
      waitMs: waitMs,
      waitReason: waitReason,
      masksFailure: masksFailure,
      raw: step,
      revisionMs: parseTimestampMs(meta.updatedAt || step.updatedAt || meta.completedAt || step.completedAt || transitions[transitions.length - 1]?.timestamp),
      summaryLine: parts.join(' · '),
      expanded: false,
      detailLoaded: false,
      detailText: null,
      detailTruncated: false,
      detailLoader: customLoader || function () { return defaultDetailLoader(step); }
    };
  }

  function createEmptyCascadeState(cascadeId) {
    return {
      cascadeId: String(cascadeId || ''),
      transport: 'idle',
      lastEventAt: 0,
      disconnectReason: '',
      retryAttempt: 0,
      runStatus: 'UNSPECIFIED',
      terminationReason: 'UNSPECIFIED',
      cancelState: 'none',
      cancelMessage: '',
      hasReliableEventSource: false,
      eventSeq: 0,
      eventLog: [],
      stepsByIndex: Object.create(null),
      stepOrder: []
    };
  }

  function canTransitionStepStatus(prevStatus, nextStatus) {
    if (!prevStatus || prevStatus === 'UNSPECIFIED') return true;
    var prevRank = STEP_RANK[prevStatus] !== undefined ? STEP_RANK[prevStatus] : 0;
    var nextRank = STEP_RANK[nextStatus] !== undefined ? STEP_RANK[nextStatus] : 0;
    if (prevRank >= 4 && nextRank < 4) return false;
    if (nextRank < prevRank) return false;
    return true;
  }

  function mergeSteps(state, rawSteps, detailLoaderFactory) {
    if (!Array.isArray(rawSteps)) return;
    for (var i = 0; i < rawSteps.length; i++) {
      var raw = rawSteps[i];
      if (!raw || typeof raw !== 'object') continue;
      var summary = summarizeStep(raw, {
        index: i,
        detailLoader: typeof detailLoaderFactory === 'function' ? detailLoaderFactory(raw, i) : undefined
      });
      var key = String(summary.stepIndex);
      var prev = state.stepsByIndex[key];
      if (!prev) {
        state.stepsByIndex[key] = summary;
        if (state.stepOrder.indexOf(summary.stepIndex) === -1) {
          state.stepOrder.push(summary.stepIndex);
        }
      } else {
        if (prev.revisionMs !== null && summary.revisionMs !== null && summary.revisionMs < prev.revisionMs) continue;
        if (!canTransitionStepStatus(prev.status, summary.status)) continue;
        var merged = Object.assign({}, prev.raw, raw);
        ['metadata', 'runCommand', 'shellExec'].forEach(function (field) {
          if (prev.raw[field] || raw[field]) merged[field] = Object.assign({}, prev.raw[field], raw[field]);
          if ((field === 'runCommand' || field === 'shellExec') && raw[field] && raw[field].exitCode !== undefined && raw[field].exitCodeUnknown === undefined) merged[field].exitCodeUnknown = false;
        });
        summary = summarizeStep(merged, {index: i, detailLoader: typeof detailLoaderFactory === 'function' ? detailLoaderFactory(merged, i) : undefined});
        var nextStatus = canTransitionStepStatus(prev.status, summary.status) ? summary.status : prev.status;
        state.stepsByIndex[key] = Object.assign({}, prev, summary, {
          status: nextStatus,
          expanded: prev.expanded,
          detailLoaded: false,
          detailText: null,
          detailTruncated: false
        });
      }
    }
    state.stepOrder.sort(function (a, b) { return a - b; });
  }

  function hasServerCancelConfirmation(state, payload) {
    if (!payload || typeof payload !== 'object') return false;
    var rawStatus = payload.status !== undefined ? payload.status : payload.runStatus;
    var rs = normalizeRunStatus(rawStatus);
    var tr = normalizeTerminationReason(payload.terminationReason || (payload.executorLoopStatus && payload.executorLoopStatus.terminationReason));
    if (rs === 'RUNNING' || rs === 'BUSY') return false;
    if (rs === 'CANCELING' || payload.confirmed === true) return true;
    if (tr === 'USER_CANCELED') return true;
    var stStr = String(rawStatus !== undefined && rawStatus !== null ? rawStatus : '')
      .trim()
      .toUpperCase()
      .replace(/^CASCADE_RUN_STATUS_/, '');
    if (stStr === 'CANCELING' || stStr === 'USER_CANCELED' || stStr === 'CANCELED' || stStr === 'CANCELLED') return true;
    return false;
  }

  function applyEventToCascade(state, ev) {
    if (!ev || typeof ev !== 'object') return state;
    var ts = Number(ev.ts) || Date.now();
    state.eventSeq += 1;
    state.lastEventAt = ts;
    state.eventLog.push({
      seq: state.eventSeq,
      ts: ts,
      type: String(ev.type || 'unknown'),
      payload: ev.payload || null
    });
    if (state.eventLog.length > MAX_EVENT_LOG) {
      state.eventLog.shift();
    }

    var type = ev.type;
    var payload = ev.payload || ev;

    if (type === 'stream_state') {
      var tr = String(payload.transport || ev.transport || 'idle');
      if (tr === 'connecting' || tr === 'connected' || tr === 'reconnecting' || tr === 'disconnected' || tr === 'idle') {
        state.transport = tr;
      }
      if (payload.error || ev.error || payload.reason || ev.reason) {
        state.disconnectReason = String(payload.error || ev.error || payload.reason || ev.reason);
      } else if (tr === 'connected') {
        state.disconnectReason = '';
      }
      if (payload.retryAttempt !== undefined || ev.retryAttempt !== undefined) {
        state.retryAttempt = Number(payload.retryAttempt !== undefined ? payload.retryAttempt : ev.retryAttempt) || 0;
      } else if (tr === 'connected') {
        state.retryAttempt = 0;
      }
      if (tr === 'connected') state.hasReliableEventSource = true;
      return state;
    }

    if (type === 'agent_state_update' || type === 'snapshot') {
      if (type === 'agent_state_update') state.hasReliableEventSource = true;
      // Historical UI snapshots restore content, not connection liveness.
      if (type === 'agent_state_update') {
        state.transport = 'connected'; state.disconnectReason = ''; state.retryAttempt = 0;
      }
      var stObj = payload.state || payload;
      if (!(type === 'snapshot' && state.liveReceived) && (stObj.status !== undefined || stObj.runStatus !== undefined)) {
        state.runStatus = normalizeRunStatus(stObj.status !== undefined ? stObj.status : stObj.runStatus);
      }
      if (!(type === 'snapshot' && state.liveReceived) && (stObj.terminationReason !== undefined || (stObj.executorLoopStatus && stObj.executorLoopStatus.terminationReason !== undefined))) {
        state.terminationReason = normalizeTerminationReason(
          stObj.terminationReason !== undefined ? stObj.terminationReason : stObj.executorLoopStatus.terminationReason
        );
      }
      var rawSteps = (stObj.trajectorySlice && stObj.trajectorySlice.stepsInSlice)
        || (stObj.trajectory && stObj.trajectory.steps)
        || stObj.steps
        || [];
      if (type === 'snapshot' && state.liveReceived) rawSteps = rawSteps.filter(function (step, i) {
        var index = step.sourceTrajectoryStepInfo?.stepIndex ?? step.stepIndex ?? i;
        return !state.stepsByIndex[String(index)];
      });
      mergeSteps(state, rawSteps, ev.detailLoaderFactory);
      if (type === 'agent_state_update') state.liveReceived = true;

      if (!(type === 'snapshot' && state.liveReceived) && hasServerCancelConfirmation(state, stObj)) {
        state.cancelState = 'confirmed_canceled';
        state.cancelMessage = '';
      }
      return state;
    }

    if (type === 'cancel_requested') {
      state.cancelState = 'requested';
      state.cancelMessage = '';
      return state;
    }

    if (type === 'cancel_confirmed') {
      state.cancelState = 'confirmed_canceled';
      state.cancelMessage = '';
      if (payload.runStatus) state.runStatus = normalizeRunStatus(payload.runStatus);
      return state;
    }

    if (type === 'local_abort' || type === 'stream_aborted_unconfirmed') {
      state.cancelState = 'stream_aborted_unconfirmed';
      state.cancelMessage = STREAM_ABORTED_MSG;
      if (state.transport === 'connected' || state.transport === 'connecting') {
        state.transport = 'disconnected';
      }
      return state;
    }

    if (type === 'cancel_failed') {
      state.cancelState = 'cancel_failed';
      state.cancelMessage = String(payload.error || ev.error || 'Cancel failed');
      return state;
    }

    return state;
  }

  function localizeTransport(tr) {
    var s = String(tr || 'idle').trim().toLowerCase();
    if (s === 'connected') return t('connected', '已連線');
    if (s === 'connecting') return t('connecting', '連線中');
    if (s === 'reconnecting') return t('reconnecting', '重新連線中');
    if (s === 'disconnected') return t('disconnected', '已中斷連線');
    if (s === 'idle' || !s) return t('idle', '閒置');
    return String(tr);
  }

  function localizeStepStatus(st) {
    var s = String(st || 'UNSPECIFIED').trim().toUpperCase();
    if (s === 'DONE') return t('Done', '已完成');
    if (s === 'RUNNING') return t('Running', '執行中');
    if (s === 'GENERATING') return t('Generating', '生成中');
    if (s === 'WAITING') return t('Waiting', '等待中');
    if (s === 'PENDING') return t('Pending', '等待中');
    if (s === 'QUEUED') return t('Queued', '排隊中');
    if (s === 'ERROR') return t('Error', '錯誤');
    if (s === 'CANCELED') return t('Canceled', '已取消');
    if (s === 'INTERRUPTED') return t('Interrupted', '已中斷');
    if (s === 'INVALID') return t('Invalid', '無效');
    if (s === 'CLEARED') return t('Cleared', '已清除');
    return t('Unspecified', '未指定');
  }

  function getDisplayStatus(cascadeState) {
    if (!cascadeState) {
      return {
        label: t('No live event source (status unverified)', '無即時事件來源（狀態未驗證）'),
        tone: 'neutral',
        isRunning: false,
        honestWarning: true,
        unverified: true
      };
    }

    if (cascadeState.cancelState === 'stream_aborted_unconfirmed') {
      return {
        label: t(STREAM_ABORTED_MSG, '串流已中止（核心取消未確認）'),
        tone: 'orange',
        isRunning: false,
        honestWarning: true,
        unverified: false
      };
    }

    if (cascadeState.cancelState === 'confirmed_canceled') {
      return {
        label: t('Confirmed canceled', '已確認取消'),
        tone: 'neutral',
        isRunning: false,
        honestWarning: false,
        unverified: false
      };
    }

    if (cascadeState.transport === 'disconnected') {
      var discLabel = (cascadeState.runStatus === 'RUNNING' || cascadeState.runStatus === 'BUSY')
        ? t('disconnected (last known: running)', '已中斷連線（最後已知：執行中）')
        : t('disconnected', '已中斷連線');
      return {
        label: discLabel,
        tone: 'red',
        isRunning: false,
        honestWarning: true,
        unverified: false
      };
    }

    if (cascadeState.transport === 'reconnecting') {
      var recLabel = (cascadeState.runStatus === 'RUNNING' || cascadeState.runStatus === 'BUSY')
        ? t('reconnecting (last known: running)', '重新連線中（最後已知：執行中）')
        : t('reconnecting', '重新連線中');
      return {
        label: recLabel,
        tone: 'orange',
        isRunning: false,
        honestWarning: true,
        unverified: false
      };
    }

    if (!cascadeState.hasReliableEventSource) {
      return {
        label: t('No live event source (status unverified)', '無即時事件來源（狀態未驗證）'),
        tone: 'neutral',
        isRunning: false,
        honestWarning: true,
        unverified: true
      };
    }

    if (cascadeState.runStatus === 'CANCELING') {
      return { label: t('canceling', '取消中'), tone: 'orange', isRunning: false, honestWarning: false, unverified: false };
    }
    if (cascadeState.runStatus === 'RUNNING' || cascadeState.runStatus === 'BUSY') {
      return { label: t('running', '執行中'), tone: 'green', isRunning: true, honestWarning: false, unverified: false };
    }
    var lowRun = cascadeState.runStatus ? cascadeState.runStatus.toLowerCase() : 'idle';
    return {
      label: lowRun === 'idle' ? t('idle', '閒置') : t(lowRun, '未指定'),
      tone: 'neutral',
      isRunning: false,
      honestWarning: false,
      unverified: false
    };
  }

  function replay(events, cascadeId) {
    var list = Array.isArray(events) ? events : [];
    if (cascadeId) {
      var single = createEmptyCascadeState(cascadeId);
      for (var i = 0; i < list.length; i++) {
        var ev = list[i];
        if (!ev) continue;
        if (!ev.cascadeId || ev.cascadeId === cascadeId) {
          applyEventToCascade(single, ev);
        }
      }
      return single;
    }
    var byId = Object.create(null);
    for (var j = 0; j < list.length; j++) {
      var e = list[j];
      if (!e) continue;
      var cid = String(e.cascadeId || 'default');
      if (!byId[cid]) byId[cid] = createEmptyCascadeState(cid);
      applyEventToCascade(byId[cid], e);
    }
    return byId;
  }

  function createTaskStore() {
    var cascades = Object.create(null);
    var listeners = new Set();

    function ensureCascade(cascadeId) {
      var id = String(cascadeId || '');
      if (!cascades[id]) cascades[id] = createEmptyCascadeState(id);
      return cascades[id];
    }

    function emit() {
      listeners.forEach(function (fn) {
        try { fn(); } catch (_) {}
      });
    }

    function subscribe(fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.add(fn);
      return function () { listeners.delete(fn); };
    }

    function ingest(ev) {
      if (!ev || typeof ev !== 'object') return null;
      var cid = String(ev.cascadeId || (ev.payload && ev.payload.cascadeId) || '');
      if (!cid) return null;
      var st = ensureCascade(cid);
      applyEventToCascade(st, ev);
      emit();
      return st;
    }

    function ingestSnapshot(cascadeId, trajJson, liveSlice, isRunning) {
      if (!cascadeId) return null;
      var steps = (liveSlice && Array.isArray(liveSlice.stepsInSlice) && liveSlice.stepsInSlice.length)
        ? liveSlice.stepsInSlice
        : ((trajJson && trajJson.trajectory && Array.isArray(trajJson.trajectory.steps)) ? trajJson.trajectory.steps : []);
      var rawRun = (liveSlice && liveSlice.status !== undefined) ? liveSlice.status : (isRunning ? 'RUNNING' : 'IDLE');
      var st = ensureCascade(cascadeId);
      var hadStream = st.transport === 'connected' || st.transport === 'reconnecting' || st.transport === 'disconnected';
      if (!hadStream && steps.length === 0 && !trajJson && !liveSlice) return st;
      return ingest({
        type: 'snapshot',
        cascadeId: cascadeId,
        payload: {
          status: rawRun,
          steps: steps,
          terminationReason: liveSlice && liveSlice.executorLoopStatus && liveSlice.executorLoopStatus.terminationReason
        }
      });
    }

    function onStreamState(cascadeId, transport, extra) {
      return ingest(Object.assign({
        type: 'stream_state',
        cascadeId: cascadeId,
        transport: transport
      }, extra || {}));
    }

    function onLocalStreamAbort(cascadeId, reason) {
      return ingest({
        type: 'local_abort',
        cascadeId: cascadeId,
        reason: reason || 'local_abort'
      });
    }

    async function requestCancel(cascadeId, opts) {
      opts = opts || {};
      var cid = String(cascadeId || '');
      if (!cid) {
        return {
          ok: false,
          confirmed: false,
          cancelState: 'stream_aborted_unconfirmed',
          message: STREAM_ABORTED_MSG
        };
      }

      ingest({ type: 'cancel_requested', cascadeId: cid });
      if (typeof opts.abortStream === 'function') {
        try { opts.abortStream(); } catch (_) {}
      }

      if (!opts.hasRpc || typeof opts.invokeCancelRpc !== 'function') {
        ingest({ type: 'local_abort', cascadeId: cid, reason: 'no_rpc' });
        return {
          ok: false,
          confirmed: false,
          cancelState: 'stream_aborted_unconfirmed',
          message: STREAM_ABORTED_MSG
        };
      }

      try {
        var rpcResult = await opts.invokeCancelRpc(cid);
        if (hasServerCancelConfirmation(ensureCascade(cid), rpcResult)) {
          ingest({
            type: 'cancel_confirmed',
            cascadeId: cid,
            payload: rpcResult
          });
          return {
            ok: true,
            confirmed: true,
            cancelState: 'confirmed_canceled',
            message: 'Confirmed canceled'
          };
        }
        // Server RPC did not return confirmed CANCELING / USER_CANCELED / CANCELED
        ingest({ type: 'local_abort', cascadeId: cid, reason: 'rpc_unconfirmed' });
        return {
          ok: false,
          confirmed: false,
          cancelState: 'stream_aborted_unconfirmed',
          message: STREAM_ABORTED_MSG
        };
      } catch (err) {
        ingest({ type: 'local_abort', cascadeId: cid, error: String(err && err.message ? err.message : err) });
        return {
          ok: false,
          confirmed: false,
          cancelState: 'stream_aborted_unconfirmed',
          message: STREAM_ABORTED_MSG
        };
      }
    }

    // Scan only the visible UTF-8 prefix; do not encode/allocate the full output.
    function boundedDetail(text, limit) {
      var end = 0, bytes = 0;
      while (end < text.length) {
        var code = text.charCodeAt(end), units = 1;
        var size = code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
        if (code >= 0xD800 && code <= 0xDBFF && end + 1 < text.length) {
          var low = text.charCodeAt(end + 1);
          if (low >= 0xDC00 && low <= 0xDFFF) { units = 2; size = 4; }
        }
        if (bytes + size > limit) break;
        bytes += size;
        end += units;
      }
      return { text: text.slice(0, end), bytes: bytes, truncated: end < text.length };
    }

    async function expandStep(cascadeId, stepIndex, opts) {
      opts = opts || {};
      var maxDetailBytes = Number.isFinite(opts.maxDetailBytes) && opts.maxDetailBytes >= 0
        ? Math.floor(opts.maxDetailBytes) : 65536;
      var st = cascades[String(cascadeId || '')];
      if (!st) return null;
      var step = st.stepsByIndex[String(stepIndex)];
      if (!step) return null;
      step.expanded = true;
      if (!step.detailLoaded && typeof step.detailLoader === 'function') {
        var rawText = await Promise.resolve(step.detailLoader(step));
        if (st.stepsByIndex[String(stepIndex)] !== step) return st.stepsByIndex[String(stepIndex)];
        var str = rawText === undefined || rawText === null ? '' : String(rawText);
        var detail = boundedDetail(str, maxDetailBytes);
        step.detailText = detail.text;
        step.detailBytes = detail.bytes;
        step.detailTruncated = detail.truncated;
        step.detailLoaded = true;
      }
      emit();
      return step;
    }

    function collapseStep(cascadeId, stepIndex) {
      var st = cascades[String(cascadeId || '')];
      if (!st) return null;
      var step = st.stepsByIndex[String(stepIndex)];
      if (!step) return null;
      step.expanded = false;
      emit();
      return step;
    }

    function getTask(cascadeId) {
      var st = cascades[String(cascadeId || '')] || null;
      if (!st) return null;
      return Object.assign({}, st, {
        display: getDisplayStatus(st),
        steps: st.stepOrder.map(function (idx) { return st.stepsByIndex[String(idx)]; })
      });
    }

    function listTasks() {
      return Object.keys(cascades).map(function (id) { return getTask(id); }).filter(Boolean);
    }

    return {
      subscribe: subscribe,
      ingest: ingest,
      ingestSnapshot: ingestSnapshot,
      onStreamState: onStreamState,
      onLocalStreamAbort: onLocalStreamAbort,
      requestCancel: requestCancel,
      expandStep: expandStep,
      collapseStep: collapseStep,
      getTask: getTask,
      listTasks: listTasks
    };
  }

  var defaultStore = createTaskStore();

  function renderTasksTab(ctx) {
    ctx = ctx || {};
    var E = ctx.E;
    var ui = ctx.ui;
    if (!E || !ui) return null;
    var h = E.createElement;
    var store = ctx.taskStore || defaultStore;
    var activeWorkspace = ctx.activeWorkspace || null;
    var activeCascadeId = (ctx.cascadeId || (activeWorkspace && activeWorkspace.activeCascadeId) || '');
    var tasks = store.listTasks();
    var selectedId = activeCascadeId || (tasks[0] && tasks[0].cascadeId) || '';
    var task = selectedId ? store.getTask(selectedId) : null;
    var display = getDisplayStatus(task);

    var bannerTone = display.honestWarning ? (display.tone === 'red' ? 'red' : 'orange') : 'green';
    var steps = task ? task.steps : [];
    // Unsupported WebViews keep the normal fully rendered list instead of zero-sized rows.
    var deferRows = steps.length > 100 && root.CSS && typeof root.CSS.supports === 'function'
      && typeof root.ResizeObserver === 'function'
      && root.CSS.supports('content-visibility', 'auto')
      && root.CSS.supports('contain-intrinsic-size', '44px');

    // WebView textZoom changes glyph height without scaling rem padding/lengths.
    // Measure one real collapsed button, not all rows; update on native font changes.
    var sizingNode = null, sizingObserver = null;
    function bindStepSizing(node) {
      if (sizingObserver) sizingObserver.disconnect();
      sizingObserver = null;
      sizingNode = node;
      if (!node) return;
      var button = node.querySelector('[data-agy-step-collapsed="true"] > button');
      if (!button) return;
      function measure() {
        if (sizingNode !== node) return;
        var height = Math.max(button.offsetHeight, button.getBoundingClientRect().height);
        if (!Number.isFinite(height) || height <= 0) return;
        // Reserve above the measured border box, including fractional zoom rounding.
        var value = Math.max(44, Math.ceil(height) + 1) + 'px';
        if (node.style.getPropertyValue('--agy-step-row-size') !== value) {
          node.style.setProperty('--agy-step-row-size', value);
        }
      }
      measure();
      sizingObserver = new root.ResizeObserver(measure);
      sizingObserver.observe(button);
    }

    var isUuidSel = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(selectedId || '').trim());
    var taskLabel = selectedId
      ? (isUuidSel ? t('Current Task', '目前任務') : (t('Task', '任務') + ' · ' + selectedId.slice(0, 12)))
      : t('No active task selected', '尚未選取進行中任務');

    return h(
      'div',
      { className: 'flex flex-col gap-3 min-w-0', 'data-testid': 'agy-wb-tasks-tab', ref: deferRows ? bindStepSizing : undefined },
      h(
        ui.DetailSection,
        {
          title: t('Task Execution & Stream State', '任務執行與串流狀態'),
          collapsible: false,
          forceExpanded: true,
          'data-testid': 'agy-wb-task-status-section'
        },
        h(
          ui.CardContainer,
          null,
          h(ui.SettingsRow, {
            label: taskLabel,
            description: task && task.disconnectReason ? (t('Stream note: ', '串流說明：') + task.disconnectReason) : (task ? (t('Transport: ', '傳輸狀態：') + localizeTransport(task.transport)) : t('No live event source attached yet.', '尚未附加即時事件來源。')),
            'data-testid': 'agy-wb-task-status-row',
            rightElement: h(ui.StatusBadge, {
              text: display.label,
              tone: bannerTone,
              'data-testid': 'agy-wb-task-status-badge'
            })
          }),
          task && task.cancelState === 'stream_aborted_unconfirmed'
            ? h('div', {
                role: 'status',
                'data-testid': 'agy-wb-cancel-unconfirmed-banner',
                className: 'mx-2 mb-2 px-3 py-2 rounded-lg text-xs agy-banner-warning break-words'
              }, t(STREAM_ABORTED_MSG, '串流已中止（核心取消未確認）'))
            : null,
          (!task || !task.hasReliableEventSource)
            ? h('div', {
                'data-testid': 'agy-wb-task-limitation-banner',
                className: 'px-3 py-2 text-xs text-muted-foreground border-t border-border break-words'
              }, t('Limitation: no live stream event source received yet; state is unverified.', '限制說明：尚未收到即時串流事件來源，目前無法驗證執行狀態。'))
            : null,
          selectedId
            ? h(
                'div',
                { className: 'px-3 py-2 border-t border-border flex flex-wrap items-center gap-2' },
                h(ui.ActionButton, {
                  variant: 'secondary',
                  size: 'custom',
                  className: 'agy-wb-btn',
                  'data-testid': 'agy-wb-task-cancel-btn',
                  onClick: function () {
                    var invokeRpc = ctx.cancelCascadeInvocation
                      ? function (cid) { return ctx.cancelCascadeInvocation({ cascadeId: cid }); }
                      : null;
                    store.requestCancel(selectedId, {
                      hasRpc: Boolean(invokeRpc),
                      invokeCancelRpc: invokeRpc,
                      abortStream: ctx.abortStream
                    });
                  }
                }, t('Cancel Task', '取消任務'))
              )
            : null
        )
      ),
      h(
        ui.DetailSection,
        {
          title: t('Tool Steps', '工具步驟摘要'),
          count: steps.length,
          collapsible: false,
          forceExpanded: true,
          'data-testid': 'agy-wb-task-steps-section'
        },
        steps.length === 0
          ? h(ui.CardContainer, null, h(ui.SettingsRow, {
              label: t('No recorded steps', '尚無步驟紀錄'),
              description: t('Tool summaries appear from real trajectory or stream events.', '工具摘要僅由真實軌跡或串流事件產生。')
            }))
          : h(
              ui.CardContainer,
              null,
              steps.map(function (st) {
                var stTone = st.status === 'DONE' ? (st.isCommand ? (st.exitCode === null || st.masksFailure ? 'orange' : st.exitCode === 0 ? 'green' : 'red') : 'green')
                  : (st.status === 'ERROR' || st.status === 'INTERRUPTED' ? 'red'
                    : (st.status === 'RUNNING' || st.status === 'GENERATING' || st.status === 'WAITING' ? 'orange' : 'neutral'));
                return h(
                  'div',
                  {
                    key: String(st.stepIndex),
                    className: 'flex flex-col min-w-0',
                    'data-testid': 'agy-wb-step-row-' + st.stepIndex,
                    // Status labels are localized above; command/output evidence stays verbatim.
                    // Exclude this self-localized subtree from the generic DOM translator.
                    'data-no-i18n': '1',
                    'data-agy-step-collapsed': st.expanded ? undefined : 'true',
                    // Keep all rows searchable/focusable while skipping offscreen layout/paint.
                    // Expanded details use natural height; collapsed rows retain their 44px target.
                    style: deferRows && !st.expanded
                      ? { contentVisibility: 'auto', containIntrinsicSize: 'var(--agy-step-row-size, 44px)' }
                      : undefined
                  },
                  h(
                    'button',
                    {
                      type: 'button',
                      'aria-expanded': !!st.expanded,
                      'data-testid': 'agy-wb-step-toggle-' + st.stepIndex,
                      onClick: function () {
                        if (st.expanded) store.collapseStep(selectedId, st.stepIndex);
                        else store.expandStep(selectedId, st.stepIndex);
                      },
                      className: 'min-h-[44px] w-full px-3 py-2 flex items-center justify-between gap-2 bg-transparent border-none text-left cursor-pointer text-foreground agy-hover-subtle',
                      style: { minHeight: '44px', outlineOffset: '-2px' }
                    },
                    h('span', { className: 'text-xs font-mono truncate min-w-0 flex-1' }, '#' + st.stepIndex + ' ' + st.summaryLine),
                    h('div', { className: 'flex items-center gap-1.5 shrink-0' },
                      h(ui.StatusBadge, { text: st.status === 'DONE' && st.isCommand ? (st.masksFailure ? t('Failure masking detected', '命令可能隱藏失敗') : st.exitCode === null ? t('Exit unverified', '退出結果未確認') : st.exitCode !== 0 ? t('Command failed', '命令失敗') : t('Command exited successfully', '命令正常結束')) : localizeStepStatus(st.status), tone: stTone }),
                      h('span', { 'aria-hidden': 'true', className: 'text-xs text-muted-foreground' }, st.expanded ? '▾' : '▸')
                    )
                  ),
                  st.expanded
                    ? h('pre', {
                        'data-testid': 'agy-wb-step-detail-' + st.stepIndex,
                        className: 'm-0 px-3 py-2 text-[11px] font-mono bg-muted border-t border-border whitespace-pre-wrap break-all max-h-48 overflow-y-auto'
                      }, st.detailText || t('(No additional detail)', '（無額外詳細輸出）'))
                    : null,
                  st.expanded && st.detailTruncated
                    ? h('p', {
                        'data-testid': 'agy-wb-step-truncated-' + st.stepIndex,
                        role: 'status',
                        className: 'm-0 px-3 py-1 text-xs text-muted-foreground border-t border-border'
                      }, t('Output preview truncated at the display limit; this is not the complete output.', '輸出預覽已達顯示上限並截斷；此處並非完整輸出。'))
                    : null
                );
              })
            )
      )
    );
  }

  function registerWithWorkbench() {
    if (root.__agyProWorkbench && typeof root.__agyProWorkbench.registerTab === 'function') {
      root.__agyProWorkbench.registerTab('tasks', renderTasksTab);
    }
  }

  var api = {
    STREAM_ABORTED_MSG: STREAM_ABORTED_MSG,
    normalizeStepStatus: normalizeStepStatus,
    normalizeRunStatus: normalizeRunStatus,
    summarizeStep: summarizeStep,
    getDisplayStatus: getDisplayStatus,
    replay: replay,
    createTaskStore: createTaskStore,
    renderTasksTab: renderTasksTab,
    subscribe: defaultStore.subscribe,
    ingest: defaultStore.ingest,
    ingestSnapshot: defaultStore.ingestSnapshot,
    onStreamState: defaultStore.onStreamState,
    onLocalStreamAbort: defaultStore.onLocalStreamAbort,
    requestCancel: defaultStore.requestCancel,
    expandStep: defaultStore.expandStep,
    collapseStep: defaultStore.collapseStep,
    getTask: defaultStore.getTask,
    listTasks: defaultStore.listTasks
  };

  root.__agyTaskStore = api;
  registerWithWorkbench();
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
}
__agyInitTaskStore();
