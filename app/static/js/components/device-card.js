import { escapeHtml, formatRelativeTime } from '../lib/strings.js';
import { formatExpandedSnapshot } from '../lib/snapshot-view.js';
import {
  latestVersionFrom,
  updateBannerKind,
} from '../lib/device-update.js';
import { getPreview, putPreview } from '../lib/preview-cache.js';

const UPDATE_POLL_INTERVAL_MS = 3000;
const UPDATE_POLL_MAX_ERRORS = 10;
const LAN_MONITOR_NOTE = {
  off: 'LAN Monitor is off. Turn it on in the device WebUI.',
  missing: 'This TinyPilot does not have LAN Monitor.',
  unreachable: 'Could not reach this TinyPilot.',
  license: 'LAN Monitor needs an Automation License on this TinyPilot.',
  error: 'Could not read LAN Monitor status.',
};

function lanMonitorAvailability(payload) {
  if (payload && payload.ok === true) {
    return {
      checkable: payload.enabled === true,
      reason: payload.enabled === true ? '' : 'off',
    };
  }
  const reason = payload && LAN_MONITOR_NOTE[payload.reason] ? payload.reason : 'error';
  return { checkable: false, reason };
}

function formatCollapsedSnapshotSummary(c) {
  const checkedAt = c.last_checked || '';
  const checkedText = formatRelativeTime(checkedAt);
  const label = c.online ? 'Connected' : 'Could not reach this TinyPilot';
  return `
        <div class="status-line">
          <span class="status-dot ${c.online ? 'is-connected' : 'is-disconnected'}"></span>
          <span class="status-copy"><span class="status-label">${label}</span><span class="status-meta">, checked <span class="status-checked-at" data-checked-at="${escapeHtml(checkedAt)}">${escapeHtml(checkedText)}</span>.</span></span>
        </div>
      `;
}

function deactivateScreenshotLink(link) {
  if (!link) {
    return;
  }
  link.classList.remove('connected-screenshot-link--available');
  link.setAttribute('tabindex', '-1');
  link.setAttribute('aria-disabled', 'true');
}

function activateScreenshotLink(link) {
  if (!link) {
    return;
  }
  link.classList.add('connected-screenshot-link--available');
  link.setAttribute('tabindex', '0');
  link.removeAttribute('aria-disabled');
}

function deviceLaunchHref(device) {
  return String(device.base_url || '').trim();
}

function cachedPreviewCopy(capturedAt) {
  return `Cached preview from ${formatRelativeTime(capturedAt)}.`;
}

function livePreviewCopy(capturedAt) {
  return `Live preview, updated ${formatRelativeTime(capturedAt)}.`;
}

function checkedStatusCopy(label, checkedAt) {
  const at = checkedAt || new Date().toISOString();
  return `${label}, checked ${formatRelativeTime(at)}.`;
}

function setPreviewStatus(el, text, kind, checkedAt) {
  if (!el) {
    return;
  }
  el.textContent = text;
  // Live stays muted; every other preview status uses the caution (yellow) style.
  el.classList.toggle('connected-status--caution', Boolean(kind) && kind !== 'live');
  if (kind) {
    el.dataset.previewKind = kind;
  } else {
    delete el.dataset.previewKind;
  }
  if (checkedAt) {
    el.dataset.checkedAt = checkedAt;
  } else {
    delete el.dataset.checkedAt;
  }
}

class DeviceCard extends HTMLElement {
  constructor() {
    super();
    this._device = null;
    this._elements = {};
    this._updatePollTimer = null;
    this._desiredUpdateVersion = null;
    this._lanAlerts = [];
    this._lanCheckable = false;
    this._lanNote = '';
    this._lanStatusSeq = 0;
    this._online = null;
    this._lastChecked = '';
    this._capturedAt = null;
    this._objectUrl = null;
    this._previewState = 'loading';
    this._renameSeq = 0;
    this._renameSaving = false;
  }

  set device(value) {
    this._device = value;
    if (this.isConnected && value) {
      this._render();
    }
  }

  get device() {
    return this._device;
  }

  get desiredUpdateVersion() {
    return this._desiredUpdateVersion;
  }

  connectedCallback() {
    if (this._device) {
      this._render();
    }
  }

  disconnectedCallback() {
    this._stopUpdatePoll();
    this._revokeObjectUrl();
  }

  _revokeObjectUrl() {
    if (this._objectUrl) {
      URL.revokeObjectURL(this._objectUrl);
      this._objectUrl = null;
    }
  }

  _cacheElements() {
    const id = this._device.id;
    this._elements = {
      frame: this.querySelector(`#preview-frame-${id}`),
      screenshot: this.querySelector(`#connected-screenshot-${id}`),
      link: this.querySelector(`#connected-screenshot-link-${id}`),
      connectedStatus: this.querySelector(`#connected-status-${id}`),
      placeholder: this.querySelector(`#preview-placeholder-${id}`),
      summaryOutput: this.querySelector(`#device-collapsed-summary-${id}`),
      metricsOutput: this.querySelector(`#device-metrics-output-${id}`),
      intervalInput: this.querySelector(`#screenshot-interval-${id}`),
      expandedDetails: this.querySelector(`#device-details-${id}`),
    };
  }

  _render() {
    const device = this._device;
    if (!device) {
      return;
    }
    const id = device.id;
    const launchHref = deviceLaunchHref(device);
    this.className = 'device-wrapper';
    this.innerHTML = `
      <section class="panel device-card">
        <header class="device-card-header">
          <div class="device-card-title-cluster">
            <h3 class="device-card-title">
              <button type="button" class="device-title-rename" data-rename="start" aria-label="Rename ${escapeHtml(device.friendly_name)}">${escapeHtml(device.friendly_name)}</button>
            </h3>
            <form class="device-rename-form" hidden>
              <input name="friendly_name" maxlength="60" autocomplete="off" aria-label="Friendly name">
            </form>
            <p class="device-rename-error" role="alert" hidden></p>
          </div>
        </header>
        <section class="device-section connected-system">
          <div class="connected-system-body">
            <div class="card-well">
              <div class="card-stage">
                <a
                  id="connected-screenshot-link-${id}"
                  class="connected-screenshot-link"
                  href="${escapeHtml(launchHref) || '#'}"
                  target="_blank"
                  rel="noopener noreferrer"
                  tabindex="-1"
                  aria-disabled="true"
                  aria-label="Control ${escapeHtml(device.friendly_name)}"
                >
                  <div id="preview-frame-${id}" class="preview-frame preview-frame--loading">
                    <img
                      id="connected-screenshot-${id}"
                      class="connected-screenshot"
                      alt="Latest screenshot for ${escapeHtml(device.friendly_name)}"
                      hidden
                    >
                    <div id="preview-placeholder-${id}" class="preview-placeholder preview-placeholder--loading" aria-hidden="true">
                      <div class="preview-spinner" aria-hidden="true"></div>
                    </div>
                  </div>
                </a>
              </div>
              <div class="card-stage-info" hidden>
                <div id="device-collapsed-summary-${id}" class="metrics-output">
                  Retrieving device snapshot...
                </div>
                <div class="actions device-actions">
                  <button type="button" data-action="fetch-device-snapshot" data-device-id="${id}">Refresh device info</button>
                  <button type="button" data-action="replace-api-key" data-device-id="${id}">Replace API key</button>
                  <button type="button" data-action="delete-device" data-device-id="${id}">Remove device</button>
                </div>
                <label class="lan-monitor-alerts-toggle">
                  <input
                    type="checkbox"
                    data-action="lan-monitor-alerts"
                    data-device-id="${id}"
                    disabled
                    ${device.lan_monitor_alerts ? 'checked' : ''}
                  >
                  LAN Monitor alerts
                </label>
                <p class="subtitle lan-monitor-off" hidden></p>
                <div id="device-details-${id}" class="device-details" hidden>
                  <div id="device-metrics-output-${id}" class="metrics-output"></div>
                </div>
              </div>
            </div>
            <div class="lan-monitor-alerts" hidden></div>
            <div class="card-controls">
              <div class="actions actions-connected-primary">
                <button type="button" data-action="refresh-screenshot" data-device-id="${id}">Refresh screenshot</button>
                <p id="connected-status-${id}" class="subtitle"></p>
              </div>
              <div class="actions actions-auto-refresh-row">
                <label class="inline-interval-label" for="screenshot-interval-${id}">Auto-refresh</label>
                <input
                  id="screenshot-interval-${id}"
                  class="interval-input interval-input--two-digit"
                  type="number"
                  min="0"
                  max="120"
                  step="1"
                  inputmode="numeric"
                  aria-label="Auto-refresh minutes, 0 = off"
                  title="Minutes between screenshots. 0 turns auto-refresh off."
                  value="${device.screenshot_refresh_interval_minutes || 0}"
                >
                <button type="button" data-action="save-screenshot-interval" data-device-id="${id}">Save</button>
                <button type="button" data-action="toggle-device-info" aria-pressed="false">Show device info</button>
              </div>
            </div>
          </div>
        </section>
      </section>
    `;
    this._cacheElements();
    this._paintLanMonitor();
    this._bindRename();
    this._bindDeviceInfo();
    this._showLoadingPlaceholder();
    void this._primeFromCache();
  }

  _bindDeviceInfo() {
    const card = this.querySelector('.device-card');
    const info = this.querySelector('.card-stage-info');
    const button = this.querySelector('[data-action="toggle-device-info"]');
    if (!card || !info || !button) {
      return;
    }
    button.addEventListener('click', () => {
      const showInfo = card.dataset.show !== 'info';
      card.dataset.show = showInfo ? 'info' : 'screen';
      info.hidden = !showInfo;
      button.textContent = showInfo ? 'Hide device info' : 'Show device info';
      button.setAttribute('aria-pressed', showInfo ? 'true' : 'false');
      if (showInfo) {
        void this.refreshSnapshot();
        void this._loadLanMonitorStatus();
      }
    });
  }

  async _loadLanMonitorStatus() {
    const id = this._device && this._device.id;
    if (!id) {
      return;
    }
    const seq = this._lanStatusSeq + 1;
    this._lanStatusSeq = seq;
    this._lanCheckable = false;
    this._paintLanMonitor();
    const payload = await window.dashboardApi.getJson(
      `/api/devices/${id}/lan-monitor-status`,
    );
    if (seq !== this._lanStatusSeq) {
      return;
    }
    const availability = lanMonitorAvailability(payload);
    this._lanCheckable = availability.checkable;
    this._lanNote = LAN_MONITOR_NOTE[availability.reason] || '';
    this._paintLanMonitor();
    this.dispatchEvent(new CustomEvent('lan-monitor-availability', {
      bubbles: true,
      detail: { deviceId: id, checkable: availability.checkable, reason: availability.reason },
    }));
  }

  _bindRename() {
    const header = this.querySelector('.device-card-header');
    const title = header.querySelector('.device-card-title');
    const start = header.querySelector('[data-rename="start"]');
    const form = header.querySelector('.device-rename-form');
    const input = form.querySelector('input[name="friendly_name"]');
    const error = header.querySelector('.device-rename-error');
    let suppressBlur = false;
    const showError = (text) => {
      error.hidden = !text;
      error.textContent = text || '';
    };
    const showTitle = () => {
      form.hidden = true;
      title.hidden = false;
    };
    const labelName = (name) => {
      start.textContent = name;
      start.setAttribute('aria-label', `Rename ${name}`);
    };
    const applyName = (name) => {
      // ponytail: write the name in place. Assigning this.device calls
      // _render() and drops the preview. The page list holds this object.
      this._device.friendly_name = name;
      labelName(name);
      const link = this.querySelector(`#connected-screenshot-link-${this._device.id}`);
      const image = this.querySelector(`#connected-screenshot-${this._device.id}`);
      if (link) {
        link.setAttribute('aria-label', `Control ${name}`);
      }
      if (image) {
        image.alt = `Latest screenshot for ${name}`;
      }
    };
    const commit = async () => {
      if (this._renameSaving) {
        return;
      }
      const typed = input.value.trim();
      const previous = this._device.friendly_name;
      if (!typed || typed === previous) {
        labelName(previous);
        showTitle();
        return;
      }
      this._renameSaving = true;
      const seq = this._renameSeq;
      labelName(typed);
      showTitle();
      const result = await window.dashboardApi.putJson(
        `/api/devices/${this._device.id}`,
        { friendly_name: typed },
      );
      if (seq !== this._renameSeq) {
        return;
      }
      this._renameSaving = false;
      const saved = result.device && result.device.friendly_name;
      if (result.error || typeof saved !== 'string' || !saved.trim()) {
        labelName(previous);
        showError(result.error || 'Could not rename this device.');
        return;
      }
      applyName(saved);
      showError('');
    };
    const cancel = () => {
      suppressBlur = true;
      this._renameSeq += 1;
      this._renameSaving = false;
      labelName(this._device.friendly_name);
      showTitle();
      showError('');
    };
    start.addEventListener('click', () => {
      input.value = this._device.friendly_name;
      showError('');
      title.hidden = true;
      form.hidden = false;
      input.focus();
      input.select();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        suppressBlur = true;
        cancel();
        input.blur();
        start.focus();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        suppressBlur = true;
        commit();
        start.focus();
      }
      setTimeout(() => {
        suppressBlur = false;
      }, 0);
    });
    input.addEventListener('blur', () => {
      if (suppressBlur) {
        suppressBlur = false;
        return;
      }
      commit();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      suppressBlur = true;
      commit();
    });
  }

  _showLoadingPlaceholder() {
    const { screenshot, placeholder, frame } = this._elements;
    if (screenshot) {
      screenshot.hidden = true;
      screenshot.removeAttribute('src');
      screenshot.classList.remove(
        'connected-screenshot--cached',
        'connected-screenshot--offline',
      );
    }
    if (placeholder) {
      placeholder.hidden = false;
      placeholder.className = 'preview-placeholder preview-placeholder--loading';
      placeholder.innerHTML = '<div class="preview-spinner" aria-hidden="true"></div>';
    }
    if (frame) {
      frame.className = 'preview-frame preview-frame--loading';
    }
    this._previewState = 'loading';
  }

  _showPanelPlaceholder(kind, title, detail) {
    const { screenshot, placeholder, frame, link } = this._elements;
    this._revokeObjectUrl();
    if (screenshot) {
      screenshot.hidden = true;
      screenshot.removeAttribute('src');
      screenshot.classList.remove(
        'connected-screenshot--cached',
        'connected-screenshot--offline',
      );
    }
    if (placeholder) {
      placeholder.hidden = false;
      placeholder.className = `preview-placeholder preview-placeholder--${kind}`;
      placeholder.innerHTML = `
        <p class="preview-placeholder-title">${escapeHtml(title)}</p>
        ${detail ? `<p class="preview-placeholder-detail">${escapeHtml(detail)}</p>` : ''}
      `;
    }
    if (frame) {
      frame.className = `preview-frame preview-frame--${kind}`;
    }
    deactivateScreenshotLink(link);
    this._previewState = kind;
  }

  _showCenteredLabel(text) {
    const { placeholder } = this._elements;
    if (!placeholder) {
      return;
    }
    placeholder.hidden = false;
    placeholder.className = 'preview-placeholder preview-placeholder--overlay';
    placeholder.innerHTML =
      `<p class="preview-placeholder-title">${escapeHtml(text)}</p>`;
  }

  _showImage({ blobUrl, capturedAt, kind }) {
    const { screenshot, placeholder, frame, link } = this._elements;
    if (!screenshot) {
      return;
    }
    screenshot.onerror = () => {
      screenshot.hidden = true;
      screenshot.removeAttribute('src');
      if (this._online === false) {
        this._showOfflineEmpty();
      } else {
        this._showLoadingPlaceholder();
      }
    };
    screenshot.hidden = false;
    screenshot.src = blobUrl;
    screenshot.classList.toggle('connected-screenshot--cached', kind === 'cached');
    screenshot.classList.toggle('connected-screenshot--offline', kind === 'offline');
    if (kind === 'offline') {
      this._showCenteredLabel('Offline');
    } else if (placeholder) {
      placeholder.hidden = true;
      placeholder.innerHTML = '';
    }
    if (frame) {
      frame.className = `preview-frame preview-frame--${kind}`;
    }
    if (deviceLaunchHref(this._device) && kind !== 'offline') {
      activateScreenshotLink(link);
    } else {
      deactivateScreenshotLink(link);
    }
    this._capturedAt = capturedAt;
    this._previewState = kind;
    if (kind === 'live') {
      setPreviewStatus(
        this._elements.connectedStatus,
        livePreviewCopy(capturedAt),
        'live',
        capturedAt,
      );
    } else if (kind === 'offline') {
      const checkedAt = this._lastChecked || capturedAt || new Date().toISOString();
      setPreviewStatus(
        this._elements.connectedStatus,
        checkedStatusCopy('Offline', checkedAt),
        'offline',
        checkedAt,
      );
    } else {
      setPreviewStatus(
        this._elements.connectedStatus,
        cachedPreviewCopy(capturedAt),
        'cached',
        capturedAt,
      );
    }
  }

  async _primeFromCache() {
    if (!this._device) {
      return;
    }
    const cached = await getPreview(this._device.id);
    if (!cached || !this.isConnected) {
      return;
    }
    const blob = await cached.blob();
    const capturedAt =
      cached.headers.get('X-Captured-At') || new Date().toISOString();
    this._revokeObjectUrl();
    this._objectUrl = URL.createObjectURL(blob);
    this._showImage({
      blobUrl: this._objectUrl,
      capturedAt,
      kind: 'cached',
    });
  }

  _showOfflineEmpty(checkedAt) {
    const at = checkedAt || this._lastChecked || new Date().toISOString();
    this._showPanelPlaceholder('offline', 'Offline', '');
    setPreviewStatus(
      this._elements.connectedStatus,
      checkedStatusCopy('Offline', at),
      'offline',
      at,
    );
  }

  _syncPreviewState() {
    if (this._previewState === 'no_signal' && this._online !== false) {
      return;
    }
    if (this._online === false) {
      if (this._objectUrl) {
        this._showImage({
          blobUrl: this._objectUrl,
          capturedAt: this._capturedAt || new Date().toISOString(),
          kind: 'offline',
        });
      } else {
        this._showOfflineEmpty();
      }
      return;
    }
    if (this._previewState === 'offline' && this._objectUrl) {
      this._showImage({
        blobUrl: this._objectUrl,
        capturedAt: this._capturedAt || new Date().toISOString(),
        kind: 'cached',
      });
    }
  }

  async refreshScreenshot(capturedAtByDevice) {
    if (!this._device) {
      return;
    }
    const id = this._device.id;
    const { link } = this._elements;
    deactivateScreenshotLink(link);

    if (!this._objectUrl) {
      this._showLoadingPlaceholder();
    }

    const result = await window.dashboardApi.postScreenshot(
      `/api/devices/${id}/refresh-screenshot`,
    );

    if (result.code === 'unreachable') {
      this._online = false;
      if (this._objectUrl) {
        this._showImage({
          blobUrl: this._objectUrl,
          capturedAt: this._capturedAt || new Date().toISOString(),
          kind: 'offline',
        });
      } else {
        this._showOfflineEmpty();
      }
      return;
    }

    if (result.code === 'no_signal') {
      const checkedAt = this._lastChecked || new Date().toISOString();
      this._showPanelPlaceholder('no_signal', 'No signal', '');
      // The device answered; only HDMI is missing. The preview link still
      // opens base_url. _showPanelPlaceholder deactivates every placeholder.
      if (deviceLaunchHref(this._device)) {
        activateScreenshotLink(this._elements.link);
      }
      setPreviewStatus(
        this._elements.connectedStatus,
        checkedStatusCopy('No signal', checkedAt),
        'no_signal',
        checkedAt,
      );
      return;
    }

    if (result.error || !result.blob) {
      if (this._objectUrl) {
        const kind = this._online === false ? 'offline' : 'cached';
        this._showImage({
          blobUrl: this._objectUrl,
          capturedAt: this._capturedAt || new Date().toISOString(),
          kind,
        });
      } else if (this._online === false) {
        this._showOfflineEmpty();
      } else {
        const checkedAt = new Date().toISOString();
        this._showLoadingPlaceholder();
        setPreviewStatus(
          this._elements.connectedStatus,
          result.error || 'Could not capture a screenshot.',
          'error',
          checkedAt,
        );
      }
      return;
    }

    if (result.cacheCopy) {
      try {
        await putPreview(id, result.cacheCopy);
      } catch {
        // Cache Storage is best-effort; live image still shows.
      }
    }

    capturedAtByDevice.set(String(id), result.capturedAt);
    this._revokeObjectUrl();
    this._objectUrl = URL.createObjectURL(result.blob);
    this._showImage({
      blobUrl: this._objectUrl,
      capturedAt: result.capturedAt,
      kind: 'live',
    });
  }

  _setExpandedVisible(visible) {
    const { expandedDetails, metricsOutput } = this._elements;
    if (expandedDetails) {
      expandedDetails.hidden = !visible;
    }
    if (!visible && metricsOutput) {
      metricsOutput.innerHTML = '';
    }
  }

  isDeviceInfoOpen() {
    return this.querySelector('.device-card')?.dataset.show === 'info';
  }

  async refreshSnapshot() {
    if (!this._device) {
      return;
    }
    const id = this._device.id;
    const { summaryOutput, metricsOutput } = this._elements;
    const snapshot = await window.dashboardApi.getJson(
      `/api/devices/${id}/device/snapshot`,
      { offlineError: 'Could not reach this TinyPilot.' },
    );
    const online = Boolean(snapshot.collapsed?.online);
    this._online = snapshot.error ? false : online;
    this._lastChecked = snapshot.collapsed?.last_checked || '';
    this._syncPreviewState();

    if (summaryOutput) {
      if (snapshot.error) {
        summaryOutput.textContent = snapshot.error;
      } else {
        summaryOutput.innerHTML = formatCollapsedSnapshotSummary(snapshot.collapsed);
      }
    }
    if (snapshot.error || !online) {
      this._setExpandedVisible(false);
      this._stopUpdatePoll();
    } else if (metricsOutput) {
      this._setExpandedVisible(true);
      metricsOutput.innerHTML = formatExpandedSnapshot(snapshot);
      this._syncSoftwareUpdate(snapshot);
    }
  }

  _stopUpdatePoll() {
    if (this._updatePollTimer) {
      window.clearTimeout(this._updatePollTimer);
      this._updatePollTimer = null;
    }
  }

  _syncSoftwareUpdate(snapshot) {
    const currentVersion = snapshot.collapsed?.software_version || '';
    const softwareUpdate = snapshot.expanded?.software_update || null;
    const kind = updateBannerKind(softwareUpdate, currentVersion);
    if (kind === 'available') {
      this._desiredUpdateVersion = latestVersionFrom(softwareUpdate);
    }
    if (kind === 'updating') {
      this._startUpdatePoll();
    } else {
      this._stopUpdatePoll();
    }
  }

  _setSoftwareVersionValue(html) {
    const { metricsOutput } = this._elements;
    if (!metricsOutput) {
      return;
    }
    for (const row of metricsOutput.querySelectorAll('.snapshot-row')) {
      const label = row.querySelector('span');
      if (label && label.textContent === 'Software version') {
        const value = row.querySelector('.snapshot-row__value');
        if (value) {
          value.innerHTML = html;
        }
      }
    }
  }

  _startUpdatePoll() {
    if (this._updatePollTimer || !this._device) {
      return;
    }
    this._updatePollErrors = 0;
    const id = this._device.id;
    const tick = async () => {
      const status = await window.dashboardApi.getJson(`/api/devices/${id}/device/update`);
      if (status.error) {
        this._updatePollErrors += 1;
        if (this._updatePollErrors >= UPDATE_POLL_MAX_ERRORS) {
          this._stopUpdatePoll();
          this._setSoftwareVersionValue('Lost contact during update. Refresh to check.');
          return;
        }
        this._updatePollTimer = window.setTimeout(tick, UPDATE_POLL_INTERVAL_MS);
        return;
      }
      this._updatePollErrors = 0;
      if (status.status === 'IN_PROGRESS') {
        const err = status.updateError ? ` ${escapeHtml(status.updateError)}` : '';
        this._setSoftwareVersionValue(`Updating TinyPilot…${err}`);
        this._updatePollTimer = window.setTimeout(tick, UPDATE_POLL_INTERVAL_MS);
        return;
      }
      this._stopUpdatePoll();
      if (this.isDeviceInfoOpen()) {
        await this.refreshSnapshot();
      }
    };
    this._updatePollTimer = window.setTimeout(tick, UPDATE_POLL_INTERVAL_MS);
  }

  async startUpdate() {
    if (!this._device || !this._desiredUpdateVersion) {
      return;
    }
    const id = this._device.id;
    const result = await window.dashboardApi.putJson(`/api/devices/${id}/device/update`, {
      version: this._desiredUpdateVersion,
    });
    if (result.error) {
      this._setSoftwareVersionValue(
        `${escapeHtml(this._desiredUpdateVersion)} <span class="snapshot-section-error-text">${escapeHtml(result.error)}</span>`,
      );
      return;
    }
    this._setSoftwareVersionValue('Updating TinyPilot…');
    this._startUpdatePoll();
  }

  setLanMonitorState({ alerts }) {
    this._lanAlerts = Array.isArray(alerts) ? alerts : [];
    this._paintLanMonitor();
  }

  refreshLanMonitorTimes() {
    for (const el of this.querySelectorAll('[data-offline-at]')) {
      const label = el.dataset.label || '';
      el.textContent = `${label} went offline, ${formatRelativeTime(el.dataset.offlineAt)}.`;
    }
  }

  _paintLanMonitor() {
    const device = this._device;
    if (!device) {
      return;
    }
    const card = this.querySelector('.device-card');
    const box = this.querySelector('input[data-action="lan-monitor-alerts"]');
    const off = this.querySelector('.lan-monitor-off');
    const list = this.querySelector('.lan-monitor-alerts');
    const alerts = this._lanAlerts;
    box.disabled = !this._lanCheckable;
    box.checked = Boolean(device.lan_monitor_alerts);
    off.hidden = !this._lanNote;
    off.textContent = this._lanNote;
    list.hidden = alerts.length === 0;
    list.innerHTML = alerts.map((alert) => {
      const label = escapeHtml(alert.displayLabel);
      const when = escapeHtml(formatRelativeTime(alert.offlineAt));
      return (
        `<p class="lan-monitor-alert">` +
        `<span class="subtitle connected-status--caution" data-offline-at="${escapeHtml(alert.offlineAt)}" data-label="${label}">` +
        `${label} went offline, ${when}.</span>` +
        `<button type="button" data-action="dismiss-lan-monitor-alert" data-device-id="${device.id}" data-host-id="${escapeHtml(alert.deviceId)}">Dismiss</button>` +
        `</p>`
      );
    }).join('');
    if (alerts.length) {
      card.dataset.lanAlerts = 'open';
    } else {
      delete card.dataset.lanAlerts;
    }
  }

}

customElements.define('device-card', DeviceCard);
