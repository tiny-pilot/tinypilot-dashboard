import './components/device-card.js';
import {
  applyLanMonitorPoll,
  dismissLanMonitorAlert,
} from './lib/lan-monitor.js';
import { formatRelativeTime } from './lib/strings.js';
// preview-cache.js (imported via device-card) sets window.tinypilotPreviewCache.

const ADD_DEVICE_TOGGLE_LABEL = 'Add a device';
const ADD_DEVICE_MODAL_LABEL = 'Add a TinyPilot device';
const ADD_DEVICE_SUBMIT_LABEL = 'Add device';
const DELETE_DEVICE_MODAL_LABEL = 'Remove device';
const REPLACE_API_KEY_MODAL_LABEL = 'Replace API key';
const UPDATE_DEVICE_MODAL_LABEL = 'Update TinyPilot';
const DEVICES_PER_PAGE = 8;
const CONNECTED_STATUS_REFRESH_INTERVAL_MS = 30_000;
const LAN_MONITOR_POLL_MS = 90_000;

class DashboardApp extends HTMLElement {
  constructor() {
    super();
    this._elements = {};
    this._allDevices = [];
    this._currentPage = 1;
    this._pendingDeleteDeviceId = null;
    this._pendingReplaceApiKeyDeviceId = null;
    this._pendingUpdateCard = null;
    this._screenshotAutoRefreshTimers = new Map();
    this._screenshotCapturedAtByDevice = new Map();
    this._lanMonitor = new Map();
  }

  connectedCallback() {
    const v = this.dataset.assetVersion || '1';
    const dashboardVersion = this.dataset.dashboardVersion || '';
    this.attachShadow({ mode: 'open' });
    this.shadowRoot.innerHTML = `
      <link rel="stylesheet" href="/static/css/dashboard.css?v=${encodeURIComponent(v)}">
      <header class="topbar">
        <div class="topbar-brand">
          <img class="topbar-logo" src="/static/img/tinypilot-logo.svg?v=${encodeURIComponent(v)}" alt="TinyPilot">
          ${dashboardVersion ? `<span class="topbar-version" title="Dashboard version">v${dashboardVersion}</span>` : ''}
        </div>
        <div class="topbar-actions">
          <button id="add-device-toggle" type="button" class="theme-toggle">${ADD_DEVICE_TOGGLE_LABEL}</button>
        </div>
      </header>
      <main class="dashboard">
        <div id="device-sections" class="device-grid"></div>
        <div id="device-pagination" class="pagination pagination-footer"></div>
      </main>
      <div id="add-device-modal" class="modal" hidden role="dialog" aria-modal="true" aria-labelledby="add-device-heading">
        <button type="button" class="modal-backdrop" id="add-device-modal-backdrop" tabindex="-1" aria-label="Close dialog"></button>
        <section class="modal-panel panel">
          <header class="modal-header">
            <h2 id="add-device-heading">${ADD_DEVICE_MODAL_LABEL}</h2>
            <button type="button" class="modal-close" id="add-device-modal-close" aria-label="Close">&times;</button>
          </header>
          <form id="add-device-form" class="form-grid">
            <label>
              Friendly name
              <input name="friendly_name" required maxlength="60" autocomplete="off">
            </label>
            <label>
              TinyPilot device URL
              <input name="base_url" type="url" placeholder="https://192.168.1.44" required autocomplete="off">
            </label>
            <label>
              API key
              <input name="api_key" type="password" required autocomplete="off" spellcheck="false">
            </label>
            <button type="submit" class="form-submit">${ADD_DEVICE_SUBMIT_LABEL}</button>
          </form>
          <p id="add-device-status" class="subtitle"></p>
        </section>
      </div>
      <div id="delete-device-modal" class="modal" hidden role="dialog" aria-modal="true" aria-labelledby="delete-device-heading">
        <button type="button" class="modal-backdrop" id="delete-device-modal-backdrop" tabindex="-1" aria-label="Close dialog"></button>
        <section class="modal-panel panel">
          <header class="modal-header">
            <h2 id="delete-device-heading">${DELETE_DEVICE_MODAL_LABEL}</h2>
            <button type="button" class="modal-close" id="delete-device-modal-close" aria-label="Close">&times;</button>
          </header>
          <p class="subtitle">Type REMOVE to remove this device from your Dashboard.</p>
          <form id="delete-device-form" class="form-grid">
            <label>
              Confirmation
              <input name="confirm" required autocomplete="off" spellcheck="false" placeholder="REMOVE">
            </label>
            <div class="actions delete-device-actions">
              <button type="button" id="delete-device-cancel">Cancel</button>
              <button type="submit" class="button-danger-quiet">Remove device</button>
            </div>
          </form>
          <p id="delete-device-status" class="subtitle"></p>
        </section>
      </div>
      <div id="replace-api-key-modal" class="modal" hidden role="dialog" aria-modal="true" aria-labelledby="replace-api-key-heading">
        <button type="button" class="modal-backdrop" id="replace-api-key-modal-backdrop" tabindex="-1" aria-label="Close dialog"></button>
        <section class="modal-panel panel">
          <header class="modal-header">
            <h2 id="replace-api-key-heading">${REPLACE_API_KEY_MODAL_LABEL}</h2>
            <button type="button" class="modal-close" id="replace-api-key-modal-close" aria-label="Close">&times;</button>
          </header>
          <p class="subtitle">Create a key on the device under System → API Keys,<br>then paste it here.</p>
          <form id="replace-api-key-form" class="form-grid">
            <label>
              New API key
              <input name="api_key" type="password" required autocomplete="off" spellcheck="false">
            </label>
            <div class="actions replace-api-key-actions">
              <button type="button" id="replace-api-key-cancel">Cancel</button>
              <button type="submit">Save</button>
            </div>
          </form>
          <p id="replace-api-key-status" class="subtitle"></p>
        </section>
      </div>
      <div id="update-device-modal" class="modal" hidden role="dialog" aria-modal="true" aria-labelledby="update-device-heading">
        <button type="button" class="modal-backdrop" id="update-device-modal-backdrop" tabindex="-1" aria-label="Close dialog"></button>
        <section class="modal-panel panel">
          <header class="modal-header">
            <h2 id="update-device-heading">${UPDATE_DEVICE_MODAL_LABEL}</h2>
            <button type="button" class="modal-close" id="update-device-modal-close" aria-label="Close">&times;</button>
          </header>
          <p class="subtitle">Install TinyPilot <strong id="update-device-version"></strong> on this device? The device will restart during the update.</p>
          <div class="actions update-device-actions">
            <button type="button" id="update-device-cancel">Cancel</button>
            <button type="button" id="update-device-confirm">Update</button>
          </div>
        </section>
      </div>
    `;

    this._elements = {
      deviceSections: this.shadowRoot.getElementById('device-sections'),
      devicePagination: this.shadowRoot.getElementById('device-pagination'),
      addDeviceToggle: this.shadowRoot.getElementById('add-device-toggle'),
      addDeviceModal: this.shadowRoot.getElementById('add-device-modal'),
      addDeviceHeading: this.shadowRoot.getElementById('add-device-heading'),
      addDeviceModalClose: this.shadowRoot.getElementById('add-device-modal-close'),
      addDeviceModalBackdrop: this.shadowRoot.getElementById('add-device-modal-backdrop'),
      addDeviceForm: this.shadowRoot.getElementById('add-device-form'),
      addDeviceStatus: this.shadowRoot.getElementById('add-device-status'),
      deleteDeviceModal: this.shadowRoot.getElementById('delete-device-modal'),
      deleteDeviceModalClose: this.shadowRoot.getElementById('delete-device-modal-close'),
      deleteDeviceModalBackdrop: this.shadowRoot.getElementById('delete-device-modal-backdrop'),
      deleteDeviceForm: this.shadowRoot.getElementById('delete-device-form'),
      deleteDeviceCancel: this.shadowRoot.getElementById('delete-device-cancel'),
      deleteDeviceStatus: this.shadowRoot.getElementById('delete-device-status'),
      replaceApiKeyModal: this.shadowRoot.getElementById('replace-api-key-modal'),
      replaceApiKeyModalClose: this.shadowRoot.getElementById('replace-api-key-modal-close'),
      replaceApiKeyModalBackdrop: this.shadowRoot.getElementById('replace-api-key-modal-backdrop'),
      replaceApiKeyForm: this.shadowRoot.getElementById('replace-api-key-form'),
      replaceApiKeyCancel: this.shadowRoot.getElementById('replace-api-key-cancel'),
      replaceApiKeyStatus: this.shadowRoot.getElementById('replace-api-key-status'),
      updateDeviceModal: this.shadowRoot.getElementById('update-device-modal'),
      updateDeviceModalClose: this.shadowRoot.getElementById('update-device-modal-close'),
      updateDeviceModalBackdrop: this.shadowRoot.getElementById('update-device-modal-backdrop'),
      updateDeviceCancel: this.shadowRoot.getElementById('update-device-cancel'),
      updateDeviceConfirm: this.shadowRoot.getElementById('update-device-confirm'),
      updateDeviceVersion: this.shadowRoot.getElementById('update-device-version'),
    };

    this._bind();
    void this._refreshDeviceList();
    window.setInterval(() => this._refreshConnectedStatusTimes(), CONNECTED_STATUS_REFRESH_INTERVAL_MS);
  }

  _bind() {
    const e = this._elements;
    e.addDeviceToggle.textContent = ADD_DEVICE_TOGGLE_LABEL;
    e.addDeviceToggle.addEventListener('click', () => {
      if (e.addDeviceModal.hasAttribute('hidden')) {
        this._openAddDeviceModal();
      } else {
        this._closeAddDeviceModal();
      }
    });
    e.addDeviceModalClose.addEventListener('click', () => this._closeAddDeviceModal());
    e.addDeviceModalBackdrop.addEventListener('click', () => this._closeAddDeviceModal());
    e.deleteDeviceModalClose.addEventListener('click', () => this._closeDeleteDeviceModal());
    e.deleteDeviceModalBackdrop.addEventListener('click', () => this._closeDeleteDeviceModal());
    e.deleteDeviceCancel.addEventListener('click', () => this._closeDeleteDeviceModal());
    e.replaceApiKeyModalClose.addEventListener('click', () => this._closeReplaceApiKeyModal());
    e.replaceApiKeyModalBackdrop.addEventListener('click', () => this._closeReplaceApiKeyModal());
    e.replaceApiKeyCancel.addEventListener('click', () => this._closeReplaceApiKeyModal());
    e.updateDeviceModalClose.addEventListener('click', () => this._closeUpdateDeviceModal());
    e.updateDeviceModalBackdrop.addEventListener('click', () => this._closeUpdateDeviceModal());
    e.updateDeviceCancel.addEventListener('click', () => this._closeUpdateDeviceModal());
    e.updateDeviceConfirm.addEventListener('click', () => {
      void this._confirmUpdateDevice();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') {
        return;
      }
      if (e.updateDeviceModal && !e.updateDeviceModal.hasAttribute('hidden')) {
        this._closeUpdateDeviceModal();
        event.preventDefault();
        return;
      }
      if (e.replaceApiKeyModal && !e.replaceApiKeyModal.hasAttribute('hidden')) {
        this._closeReplaceApiKeyModal();
        event.preventDefault();
        return;
      }
      if (e.deleteDeviceModal && !e.deleteDeviceModal.hasAttribute('hidden')) {
        this._closeDeleteDeviceModal();
        event.preventDefault();
        return;
      }
      if (e.addDeviceModal && !e.addDeviceModal.hasAttribute('hidden')) {
        this._closeAddDeviceModal();
        event.preventDefault();
      }
    });

    this._bindAddDeviceForm();
    this._bindDeleteDeviceForm();
    this._bindReplaceApiKeyForm();
    e.deviceSections.addEventListener('click', (event) => {
      void this._onDeviceSectionClick(event);
    });
    e.deviceSections.addEventListener('change', (event) => {
      const input = event.target.closest('input[data-action="lan-monitor-alerts"]');
      if (!input) {
        return;
      }
      void this._setLanMonitorAlerts(input.dataset.deviceId, input.checked);
    });
    e.deviceSections.addEventListener('lan-monitor-availability', (event) => {
      this._onLanMonitorAvailability(event.detail || {});
    });
    this.shadowRoot.addEventListener('click', (event) => {
      void this._onPaginationClick(event);
    });
  }

  _addDeviceModalHeadingText() {
    return ADD_DEVICE_MODAL_LABEL;
  }

  _syncAddDeviceModalState() {
    const { addDeviceModal, addDeviceHeading } = this._elements;
    if (!addDeviceModal || !addDeviceHeading) {
      return;
    }
    addDeviceHeading.textContent = this._addDeviceModalHeadingText();
    if (this._allDevices.length === 0) {
      this._openAddDeviceModal();
    }
  }

  _openAddDeviceModal() {
    const e = this._elements;
    e.addDeviceHeading.textContent = this._addDeviceModalHeadingText();
    e.addDeviceModal.removeAttribute('hidden');
    document.body.style.overflow = 'hidden';
    if (e.addDeviceStatus) {
      e.addDeviceStatus.textContent = '';
    }
    window.requestAnimationFrame(() => {
      const firstInput = e.addDeviceForm?.querySelector('input[name="friendly_name"]');
      firstInput?.focus();
    });
  }

  _closeAddDeviceModal() {
    const { addDeviceModal } = this._elements;
    if (!addDeviceModal || addDeviceModal.hasAttribute('hidden')) {
      return;
    }
    addDeviceModal.setAttribute('hidden', '');
    document.body.style.overflow = '';
  }

  _openDeleteDeviceModal(deviceId) {
    const e = this._elements;
    this._pendingDeleteDeviceId = String(deviceId);
    e.deleteDeviceForm?.reset();
    if (e.deleteDeviceStatus) {
      e.deleteDeviceStatus.textContent = '';
    }
    e.deleteDeviceModal.removeAttribute('hidden');
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(() => {
      e.deleteDeviceForm?.querySelector('input[name="confirm"]')?.focus();
    });
  }

  _closeDeleteDeviceModal() {
    const { deleteDeviceModal } = this._elements;
    if (!deleteDeviceModal || deleteDeviceModal.hasAttribute('hidden')) {
      return;
    }
    deleteDeviceModal.setAttribute('hidden', '');
    this._pendingDeleteDeviceId = null;
    this._elements.deleteDeviceForm?.reset();
    if (this._elements.deleteDeviceStatus) {
      this._elements.deleteDeviceStatus.textContent = '';
    }
    document.body.style.overflow = '';
  }

  _openReplaceApiKeyModal(deviceId) {
    const e = this._elements;
    this._pendingReplaceApiKeyDeviceId = String(deviceId);
    e.replaceApiKeyForm?.reset();
    if (e.replaceApiKeyStatus) {
      e.replaceApiKeyStatus.textContent = '';
    }
    e.replaceApiKeyModal.removeAttribute('hidden');
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(() => {
      e.replaceApiKeyForm?.querySelector('input[name="api_key"]')?.focus();
    });
  }

  _closeReplaceApiKeyModal() {
    const { replaceApiKeyModal } = this._elements;
    if (!replaceApiKeyModal || replaceApiKeyModal.hasAttribute('hidden')) {
      return;
    }
    replaceApiKeyModal.setAttribute('hidden', '');
    this._pendingReplaceApiKeyDeviceId = null;
    this._elements.replaceApiKeyForm?.reset();
    if (this._elements.replaceApiKeyStatus) {
      this._elements.replaceApiKeyStatus.textContent = '';
    }
    document.body.style.overflow = '';
  }

  _openUpdateDeviceModal(card) {
    const version = card?.desiredUpdateVersion;
    if (!version) {
      return;
    }
    const e = this._elements;
    this._pendingUpdateCard = card;
    if (e.updateDeviceVersion) {
      e.updateDeviceVersion.textContent = version;
    }
    e.updateDeviceModal.removeAttribute('hidden');
    document.body.style.overflow = 'hidden';
    window.requestAnimationFrame(() => {
      e.updateDeviceConfirm?.focus();
    });
  }

  _closeUpdateDeviceModal() {
    const { updateDeviceModal } = this._elements;
    if (!updateDeviceModal || updateDeviceModal.hasAttribute('hidden')) {
      return;
    }
    updateDeviceModal.setAttribute('hidden', '');
    this._pendingUpdateCard = null;
    document.body.style.overflow = '';
  }

  async _confirmUpdateDevice() {
    const card = this._pendingUpdateCard;
    this._closeUpdateDeviceModal();
    if (card) {
      await card.startUpdate();
    }
  }

  _bindAddDeviceForm() {
    const { addDeviceForm, addDeviceStatus } = this._elements;
    if (!addDeviceForm) {
      return;
    }
    addDeviceForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const formData = new FormData(addDeviceForm);
      const payload = {
        friendly_name: formData.get('friendly_name'),
        base_url: formData.get('base_url'),
        api_key: formData.get('api_key'),
      };
      const result = await window.dashboardApi.postJson('/api/devices', payload);
      if (result.error) {
        if (addDeviceStatus) {
          addDeviceStatus.textContent = result.error;
        }
        return;
      }
      if (addDeviceStatus) {
        addDeviceStatus.textContent = `Added device: ${result.device.friendly_name}`;
      }
      addDeviceForm.reset();
      this._currentPage = Number.MAX_SAFE_INTEGER;
      await this._refreshDeviceList();
      this._closeAddDeviceModal();
    });
  }

  _bindDeleteDeviceForm() {
    const { deleteDeviceForm, deleteDeviceStatus } = this._elements;
    if (!deleteDeviceForm) {
      return;
    }
    deleteDeviceForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const deviceId = this._pendingDeleteDeviceId;
      if (!deviceId) {
        return;
      }
      const typed = String(
        new FormData(deleteDeviceForm).get('confirm') || '',
      ).trim();
      if (typed !== 'REMOVE') {
        if (deleteDeviceStatus) {
          deleteDeviceStatus.textContent = 'Type REMOVE exactly to confirm.';
        }
        return;
      }
      const result = await window.dashboardApi.deleteJson(
        `/api/devices/${deviceId}`,
      );
      if (result.error) {
        if (deleteDeviceStatus) {
          deleteDeviceStatus.textContent = `Could not remove device: ${result.error}`;
        }
        return;
      }
      this._closeDeleteDeviceModal();
      await this._refreshDeviceList();
    });
  }

  _bindReplaceApiKeyForm() {
    const { replaceApiKeyForm, replaceApiKeyStatus } = this._elements;
    if (!replaceApiKeyForm) {
      return;
    }
    replaceApiKeyForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const deviceId = this._pendingReplaceApiKeyDeviceId;
      if (!deviceId) {
        return;
      }
      const apiKey = String(
        new FormData(replaceApiKeyForm).get('api_key') || '',
      ).trim();
      if (!apiKey) {
        if (replaceApiKeyStatus) {
          replaceApiKeyStatus.textContent = 'Enter a new API key.';
        }
        return;
      }
      if (replaceApiKeyStatus) {
        replaceApiKeyStatus.textContent = 'Saving…';
      }
      const result = await window.dashboardApi.putJson(
        `/api/devices/${deviceId}/api-key`,
        { api_key: apiKey },
      );
      replaceApiKeyForm.reset();
      if (result.error) {
        if (replaceApiKeyStatus) {
          replaceApiKeyStatus.textContent = result.error;
        }
        return;
      }
      if (replaceApiKeyStatus) {
        replaceApiKeyStatus.textContent = 'API key updated.';
      }
      const card = this._deviceCard(deviceId);
      if (card) {
        if (card.isDeviceInfoOpen()) {
          await card.refreshSnapshot();
        }
        await card.refreshScreenshot(this._screenshotCapturedAtByDevice);
      }
      window.setTimeout(() => this._closeReplaceApiKeyModal(), 700);
    });
  }

  _totalPages() {
    return Math.max(1, Math.ceil(this._allDevices.length / DEVICES_PER_PAGE));
  }

  _deviceCard(deviceId) {
    return this._elements.deviceSections.querySelector(
      `device-card[data-device-id="${deviceId}"]`,
    );
  }

  async _onDeviceSectionClick(event) {
    const button = event.target.closest('button[data-action]');
    if (!button) {
      return;
    }
    const action = button.dataset.action;
    const deviceId = button.dataset.deviceId;
    if (!deviceId) {
      return;
    }
    if (action === 'delete-device') {
      // In-page modal: native confirm/prompt dialogs are suppressed in some browsers.
      this._openDeleteDeviceModal(deviceId);
      return;
    }
    if (action === 'replace-api-key') {
      this._openReplaceApiKeyModal(deviceId);
      return;
    }
    const card = this._deviceCard(deviceId);
    if (!card) {
      return;
    }
    if (action === 'refresh-screenshot') {
      await card.refreshScreenshot(this._screenshotCapturedAtByDevice);
      return;
    }
    if (action === 'save-screenshot-interval') {
      const input = card.querySelector(`#screenshot-interval-${deviceId}`);
      const interval = Number.parseInt(input?.value || '0', 10);
      const result = await window.dashboardApi.postJson(
        `/api/devices/${deviceId}/screenshot-refresh-config`,
        { interval_minutes: interval }
      );
      const connectedStatus = card.querySelector(`#connected-status-${deviceId}`);
      if (result.error) {
        if (connectedStatus) {
          connectedStatus.textContent = `Auto-refresh update failed: ${result.error}`;
        }
        return;
      }
      this._scheduleScreenshotAutoRefresh(String(deviceId), result.screenshot_refresh_interval_minutes);
      if (connectedStatus) {
        connectedStatus.textContent = result.screenshot_refresh_interval_minutes > 0
          ? `Auto-refresh set to every ${result.screenshot_refresh_interval_minutes} min.`
          : 'Auto-refresh disabled.';
      }
      return;
    }
    if (action === 'fetch-device-snapshot') {
      await card.refreshSnapshot();
      return;
    }
    if (action === 'start-device-update') {
      this._openUpdateDeviceModal(card);
      return;
    }
    if (action === 'dismiss-lan-monitor-alert') {
      const entry = this._lanEntry(deviceId);
      const next = dismissLanMonitorAlert(
        { watermark: entry.watermark, alerts: entry.alerts },
        button.dataset.hostId,
      );
      entry.alerts = next.alerts;
      this._paintLanMonitor(deviceId);
    }
  }

  _deviceById(deviceId) {
    return this._allDevices.find((item) => String(item.id) === String(deviceId));
  }

  _lanEntry(deviceId) {
    const key = String(deviceId);
    let entry = this._lanMonitor.get(key);
    if (!entry) {
      entry = {
        timer: null,
        starting: false,
        watermark: null,
        alerts: [],
        hold: false,
      };
      this._lanMonitor.set(key, entry);
    }
    return entry;
  }

  _paintLanMonitor(deviceId) {
    const card = this._deviceCard(deviceId);
    if (!card) {
      return;
    }
    const entry = this._lanMonitor.get(String(deviceId));
    card.setLanMonitorState({
      alerts: entry ? entry.alerts : [],
    });
  }

  _reapplyLanMonitor() {
    for (const device of this._getVisibleDevices()) {
      this._paintLanMonitor(device.id);
    }
  }

  async _pollLanMonitor(deviceId) {
    const device = this._deviceById(deviceId);
    if (!device) {
      return;
    }
    if (!device.lan_monitor_alerts) {
      return;
    }
    const payload = await window.dashboardApi.getJson(
      `/api/devices/${deviceId}/lan-monitor`,
    );
    if (!this._deviceById(deviceId)?.lan_monitor_alerts) {
      return;
    }
    if (payload.error || payload.ok !== true) {
      return;
    }
    const entry = this._lanEntry(deviceId);
    const next = applyLanMonitorPoll(
      { watermark: entry.watermark, alerts: entry.alerts },
      payload,
    );
    entry.watermark = next.watermark;
    entry.alerts = next.alerts;
    this._paintLanMonitor(deviceId);
  }

  _onLanMonitorAvailability({ deviceId, checkable, reason }) {
    if (!deviceId) {
      return;
    }
    if (checkable && this._deviceById(deviceId)?.lan_monitor_alerts) {
      void this._ensureLanMonitorTimer(deviceId, true);
      return;
    }
    if (reason === 'unreachable') {
      return;
    }
    this._pauseLanMonitor(deviceId);
  }

  async _ensureLanMonitorTimer(deviceId, force = false) {
    const entry = this._lanEntry(deviceId);
    if (entry.hold && !force) {
      return;
    }
    entry.hold = false;
    if (entry.timer || entry.starting) {
      return;
    }
    entry.starting = true;
    try {
      await this._pollLanMonitor(deviceId);
      if (entry.hold || !this._deviceById(deviceId)?.lan_monitor_alerts) {
        return;
      }
      entry.timer = window.setInterval(() => {
        void this._pollLanMonitor(deviceId);
      }, LAN_MONITOR_POLL_MS);
    } finally {
      entry.starting = false;
    }
  }

  _stopLanMonitor(deviceId) {
    const entry = this._lanMonitor.get(String(deviceId));
    if (!entry) {
      return;
    }
    window.clearInterval(entry.timer);
    entry.timer = null;
    entry.hold = true;
    entry.watermark = null;
    entry.alerts = [];
    this._paintLanMonitor(deviceId);
  }

  _pauseLanMonitor(deviceId) {
    const entry = this._lanEntry(deviceId);
    window.clearInterval(entry.timer);
    entry.timer = null;
    entry.hold = true;
  }

  async _startCheckedLanMonitors() {
    for (const device of this._allDevices) {
      if (!device.lan_monitor_alerts) {
        continue;
      }
      await this._ensureLanMonitorTimer(device.id);
    }
  }

  async _setLanMonitorAlerts(deviceId, enabled) {
    const device = this._deviceById(deviceId);
    const result = await window.dashboardApi.putJson(
      `/api/devices/${deviceId}/lan-monitor-alerts`,
      { enabled },
    );
    if (!device) {
      return;
    }
    if (result.error || typeof result.lan_monitor_alerts !== 'boolean') {
      device.lan_monitor_alerts = !enabled;
      this._paintLanMonitor(deviceId);
      return;
    }
    device.lan_monitor_alerts = result.lan_monitor_alerts;
    if (device.lan_monitor_alerts) {
      await this._ensureLanMonitorTimer(deviceId, true);
    } else {
      this._stopLanMonitor(deviceId);
    }
  }

  async _onPaginationClick(event) {
    const button = event.target.closest('#device-pagination button[data-action]');
    if (!button) {
      return;
    }
    const totalPages = this._totalPages();
    if (button.dataset.action === 'page-prev') {
      this._currentPage = Math.max(1, this._currentPage - 1);
    } else if (button.dataset.action === 'page-next') {
      this._currentPage = Math.min(totalPages, this._currentPage + 1);
    } else {
      return;
    }
    this._renderCurrentPage();
    await this._refreshVisibleDevicePanels();
  }

  _getVisibleDevices() {
    const start = (this._currentPage - 1) * DEVICES_PER_PAGE;
    return this._allDevices.slice(start, start + DEVICES_PER_PAGE);
  }

  _renderDeviceSections(devices) {
    const container = this._elements.deviceSections;
    container.innerHTML = '';
    container.className = 'device-grid';
    // One card fills the window. Two, three, and four share the two-column
    // grid. Five and six share two rows of three. Seven and eight use two
    // rows of four. A pair is one row; the CSS drops the empty second row.
    if (devices.length === 1) {
      container.classList.add('device-grid--dense', 'device-grid--n1');
    } else if (devices.length >= 2 && devices.length <= 4) {
      container.classList.add('device-grid--dense', 'device-grid--quad');
    } else if (devices.length === 5 || devices.length === 6) {
      container.classList.add('device-grid--dense', 'device-grid--six');
    } else if (devices.length >= 7) {
      container.classList.add('device-grid--dense');
    }
    for (const device of devices) {
      const card = document.createElement('device-card');
      card.dataset.deviceId = String(device.id);
      card.device = device;
      container.appendChild(card);
    }
  }

  _renderPaginationControls() {
    const container = this._elements.devicePagination;
    const total = this._allDevices.length;
    const totalPages = Math.max(1, Math.ceil(total / DEVICES_PER_PAGE));
    const start = total === 0 ? 0 : (this._currentPage - 1) * DEVICES_PER_PAGE + 1;
    const end = Math.min(this._currentPage * DEVICES_PER_PAGE, total);
    container.innerHTML = `
    <span class="pagination-summary">Showing ${start}-${end} of ${total}</span>
    <button type="button" data-action="page-prev" ${this._currentPage <= 1 ? 'disabled' : ''}>Previous page</button>
    <span class="pagination-summary">Page ${this._currentPage} / ${totalPages}</span>
    <button type="button" data-action="page-next" ${this._currentPage >= totalPages ? 'disabled' : ''}>Next page</button>
  `;
  }

  _clearAllScreenshotAutoRefreshTimers() {
    for (const timer of this._screenshotAutoRefreshTimers.values()) {
      window.clearInterval(timer);
    }
    this._screenshotAutoRefreshTimers.clear();
  }

  _scheduleScreenshotAutoRefresh(deviceId, intervalMinutes) {
    const timer = this._screenshotAutoRefreshTimers.get(deviceId);
    if (timer) {
      window.clearInterval(timer);
      this._screenshotAutoRefreshTimers.delete(deviceId);
    }
    const intervalMs = Number(intervalMinutes) * 60 * 1000;
    if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
      return;
    }
    const newTimer = window.setInterval(() => {
      const card = this._deviceCard(deviceId);
      if (card) {
        void card.refreshScreenshot(this._screenshotCapturedAtByDevice);
      }
    }, intervalMs);
    this._screenshotAutoRefreshTimers.set(deviceId, newTimer);
  }

  _scheduleScreenshotAutoRefreshForDevices(devices) {
    this._clearAllScreenshotAutoRefreshTimers();
    for (const device of devices) {
      this._scheduleScreenshotAutoRefresh(String(device.id), device.screenshot_refresh_interval_minutes || 0);
    }
  }

  _renderCurrentPage() {
    const visibleDevices = this._getVisibleDevices();
    this._renderDeviceSections(visibleDevices);
    this._renderPaginationControls();
    this._scheduleScreenshotAutoRefreshForDevices(visibleDevices);
    this._reapplyLanMonitor();
  }

  _refreshConnectedStatusTimes() {
    for (const card of this._elements.deviceSections.querySelectorAll('device-card')) {
      const deviceId = card.dataset.deviceId;
      card.refreshLanMonitorTimes();
      const connectedStatus = card.querySelector(`#connected-status-${deviceId}`);
      if (!connectedStatus) {
        continue;
      }
      const kind = connectedStatus.dataset.previewKind;
      const checkedAt =
        connectedStatus.dataset.checkedAt
        || this._screenshotCapturedAtByDevice.get(String(deviceId));
      if (!checkedAt) {
        continue;
      }
      if (kind === 'cached') {
        connectedStatus.textContent = `Cached preview from ${formatRelativeTime(checkedAt)}.`;
      } else if (kind === 'live') {
        connectedStatus.textContent = `Live preview, updated ${formatRelativeTime(checkedAt)}.`;
      } else if (kind === 'offline') {
        connectedStatus.textContent = `Offline, checked ${formatRelativeTime(checkedAt)}.`;
      } else if (kind === 'no_signal') {
        connectedStatus.textContent = `No signal, checked ${formatRelativeTime(checkedAt)}.`;
      }
    }
    // Relative "checked … ago" is baked in at snapshot time; refresh the
    // labels so they age past "just now" like screenshot status does.
    for (const el of this._elements.deviceSections.querySelectorAll('.status-checked-at')) {
      const checkedAt = el.getAttribute('data-checked-at');
      if (checkedAt) {
        el.textContent = formatRelativeTime(checkedAt);
      }
    }
  }

  async _refreshVisibleDevicePanels() {
    const visibleDevices = this._getVisibleDevices();
    await Promise.allSettled(
      visibleDevices.map(async (device) => {
        const card = this._deviceCard(String(device.id));
        if (!card) {
          return;
        }
        await card.refreshScreenshot(this._screenshotCapturedAtByDevice);
      }),
    );
  }

  async _refreshDeviceList() {
    const payload = await window.dashboardApi.getJson('/api/devices');
    if (payload.error || !Array.isArray(payload.devices)) {
      return;
    }
    this._allDevices = payload.devices;
    const totalPages = this._totalPages();
    this._currentPage = Math.min(this._currentPage, totalPages);
    this._renderCurrentPage();
    this._syncAddDeviceModalState();
    void this._startCheckedLanMonitors();
    await this._refreshVisibleDevicePanels();
    this._refreshConnectedStatusTimes();
  }
}

customElements.define('dashboard-app', DashboardApp);
