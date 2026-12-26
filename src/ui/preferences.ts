import { providerPresets, resolveAPIStyle } from "../agent/providerPresets";
import {
  endpointError,
  isLocalURL,
  modelConnection,
  parseModelEndpoint,
} from "../agent/modelEndpoint";
import { createID } from "../utils/ids";
import {
  getPref,
  readEditableModelProfiles,
  readModelProfiles,
  setPref,
  writeModelProfiles,
} from "../utils/prefs";
import { ModelProfile } from "../core/types";
import {
  resolveProviderCapabilities,
  reasoningModes,
} from "../agent/providerCapabilities";
import { probeProviderCapabilities, ProviderProbeCheck } from "../agent/providerProbe";
import { SemanticDataStatus } from "../semantic/semanticDataManager";
import {
  catalogAlternative,
  catalogRequestID,
  fetchModelCatalog,
} from "../agent/modelCatalog";
import { renderSemanticModelControls } from "./semanticModelControls";
import { hostMenuText } from "../host/uiLocale";
import { profileLabel } from "./menuLocale";

const activeProbes = new WeakMap<Document, AbortController>();

export function renderPreferences(
  win: Window,
  editingID?: string,
  services: {
    probe?: typeof probeProviderCapabilities;
    catalog?: typeof fetchModelCatalog;
    translate?: ReturnType<typeof hostMenuText>;
  } = {},
): void {
  const t = services.translate ?? hostMenuText();
  const doc = win.document;
  const root = doc.getElementById("zaichat-preferences-root");
  if (!root) return;
  activeProbes.get(doc)?.abort();
  root.replaceChildren();
  const profiles = readEditableModelProfiles();
  const profile =
    (editingID === "new"
      ? undefined
      : profiles.find(
          (entry) => entry.id === (editingID || getPref("defaultModelProfileID")),
        ) || profiles[0]) ||
    ({
      id: createID("model"),
      displayName: "Default",
      baseURL: "https://api.openai.com/v1",
      apiKey: "",
      model: "gpt-4.1-mini",
      protocol: "auto",
      streaming: true,
      reasoningEnabled: false,
      reasoningEffort: "medium",
      timeoutMs: 45000,
      contextBudgetChars: 100000,
      evidenceBudgetChars: 60000,
    } as any);

  const profileControls = element(
    doc,
    "div",
    "zaichat-pref-actions zaichat-profile-actions",
  );
  const profileHeading = element(doc, "label");
  profileHeading.textContent = t("Saved model profiles");
  const profileList = element(doc, "select") as HTMLSelectElement;
  profileList.id = "zaichat-pref-profiles";
  profileHeading.setAttribute("for", profileList.id);
  profileList.setAttribute("aria-label", t("Saved model profiles"));
  for (const entry of editingID === "new" || !profiles.length
    ? [...profiles, profile]
    : profiles) {
    const option = element(doc, "option") as HTMLOptionElement;
    option.value = entry.id;
    option.textContent = profileLabel(entry);
    profileList.append(option);
  }
  const refreshLabels = () => {
    const stored = readEditableModelProfiles();
    for (const option of Array.from(profileList.options) as HTMLOptionElement[]) {
      const entry = stored.find((p) => p.id === option.value);
      if (entry)
        option.textContent =
          profileLabel(entry) +
          (entry.id === getPref("defaultModelProfileID") ? " · " + t("Default") : "");
    }
  };
  refreshLabels();
  profileList.value = profile.id;
  const switchProfile = (id: string) => {
    renderPreferences(win, id, services);
    const next = doc.getElementById(
      id === "new" ? "zaichat-pref-platform" : profileList.id,
    ) as HTMLSelectElement | null;
    next?.focus();
  };
  profileList.addEventListener("change", () => switchProfile(profileList.value));
  const addProfile = element(doc, "button") as HTMLButtonElement;
  addProfile.id = "zaichat-pref-add-profile";
  addProfile.textContent = t("New model profile");
  addProfile.addEventListener("click", () => switchProfile("new"));
  const defaultProfile = element(doc, "button") as HTMLButtonElement;
  defaultProfile.id = "zaichat-pref-set-default";
  defaultProfile.textContent = t(
    profile.id === getPref("defaultModelProfileID")
      ? "Default profile"
      : "Set as default",
  );
  defaultProfile.disabled =
    !profiles.some((entry) => entry.id === profile.id && entry.baseURL) ||
    profile.id === getPref("defaultModelProfileID");
  defaultProfile.addEventListener("click", () => {
    setPref("defaultModelProfileID", profile.id);
    refreshLabels();
    defaultProfile.textContent = t("Default profile");
    defaultProfile.disabled = true;
    (Zotero as any).ZaiChat?.data?.manager?.settingsChanged();
  });
  const profileHint = element(doc, "small");
  profileHint.textContent = t(
    "Save before switching profiles. Each profile keeps its own endpoint, key and model.",
  );
  profileControls.append(
    profileHeading,
    profileList,
    addProfile,
    defaultProfile,
    profileHint,
  );
  const displayMode = element(doc, "select") as HTMLSelectElement;
  displayMode.id = "zaichat-display-mode";
  for (const [value, label] of [
    ["sidebar", t("侧栏")],
    ["window", t("独立窗口")],
  ]) {
    const option = element(doc, "option") as HTMLOptionElement;
    option.value = value;
    option.textContent = label;
    displayMode.append(option);
  }
  displayMode.value = getPref("displayMode") === "window" ? "window" : "sidebar";
  displayMode.addEventListener("change", () => {
    setPref("displayMode", displayMode.value);
    (Zotero as any).ZaiChat?.data?.manager?.settingsChanged();
  });
  const platform = element(doc, "select") as HTMLSelectElement;
  platform.id = "zaichat-pref-platform";
  for (const preset of providerPresets) {
    const option = element(doc, "option") as HTMLOptionElement;
    option.value = preset.id;
    option.textContent = t(preset.label);
    platform.append(option);
  }
  platform.value = profile.provider || "auto";
  const apiStyle = element(doc, "select") as HTMLSelectElement;
  apiStyle.id = "zaichat-pref-api-style";
  for (const [value, label] of [
    ["auto", "Automatic API"],
    ["chat-completions", "Chat Completions"],
    ["responses", "Responses"],
  ]) {
    const option = element(doc, "option") as HTMLOptionElement;
    option.value = value;
    option.textContent = t(label);
    apiStyle.append(option);
  }
  apiStyle.value = profile.apiStyle || "auto";
  const name = input(doc, "text", profile.displayName);
  const url = input(doc, "url", profile.baseURL);
  url.id = "zaichat-pref-base-url";
  // Existing keys stay out of the DOM, even in password fields.
  const keyControls = element(doc, "div", "zaichat-key-controls");
  const key = input(doc, "password");
  key.id = "zaichat-pref-key";
  key.setAttribute("autocomplete", "off");
  key.setAttribute("aria-label", t("API key"));
  const removeKey = element(doc, "button") as HTMLButtonElement;
  removeKey.id = "zaichat-pref-clear-key";
  removeKey.textContent = t("Clear key");
  const keyNotice = element(doc, "small");
  keyNotice.setAttribute("role", "status");
  keyControls.append(key, removeKey, keyNotice);
  let savedKey = profile.apiKey;
  let hadKey = Boolean(savedKey);
  let keyOrigin = parseModelEndpoint(profile.baseURL)?.origin;
  const updateKeyControls = () => {
    key.disabled = !keyOrigin;
    key.placeholder = savedKey ? t("Saved key. Type to replace.") : "";
    removeKey.hidden = !(savedKey || key.value);
    keyNotice.textContent = !keyOrigin
      ? t(endpointError)
      : !savedKey && !key.value && hadKey
        ? t("Key cleared. Save to apply or reopen this profile to cancel.")
        : "";
  };
  const clearKey = () => {
    key.value = "";
    savedKey = "";
    updateKeyControls();
  };
  const connection = () =>
    modelConnection({
      baseURL: url.value,
      apiKey: key.value || savedKey,
      apiKeyOrigin: keyOrigin || "",
    });
  updateKeyControls();
  const model = input(doc, "text", profile.model);
  model.id = "zaichat-pref-model";
  model.setAttribute("aria-label", t("Request model ID"));
  const modelControls = element(doc, "div", "zaichat-model-controls");
  const modelList = element(doc, "select") as HTMLSelectElement;
  modelList.id = "zaichat-pref-model-catalog";
  modelList.setAttribute("aria-label", t("提供商模型列表"));
  const fetchModels = element(doc, "button") as HTMLButtonElement;
  fetchModels.id = "zaichat-pref-fetch-models";
  fetchModels.textContent = t("获取模型列表");
  const catalogStatus = element(doc, "span");
  modelList.hidden = true;
  const alias = element(doc, "div", "zaichat-model-alias");
  const aliasHint = element(doc, "small");
  aliasHint.textContent = t("Bailian usually omits vanchin/ in requests.");
  const toggleID = element(doc, "button") as HTMLButtonElement;
  alias.append(aliasHint, toggleID);
  modelControls.append(model, alias, fetchModels, modelList, catalogStatus);
  const catalogProvider = () => ({
    baseURL: url.value,
    provider: platform.value as ModelProfile["provider"],
  });
  let catalogID = model.value.trim();
  const updateAlias = () => {
    const requestID = model.value.trim();
    const provider = catalogProvider();
    if (requestID !== catalogID && requestID !== catalogRequestID(provider, catalogID))
      catalogID = requestID;
    const alternative = catalogAlternative(provider, catalogID, requestID);
    model.title = requestID;
    alias.hidden = !alternative;
    toggleID.title = alternative?.id || "";
    toggleID.textContent = alternative ? t(alternative.label) : "";
    modelList.value = catalogID;
    if (modelList.selectedIndex < 0) modelList.value = "";
  };
  const setRequestID = (value: string) => {
    model.value = value;
    model.dispatchEvent(new doc.defaultView!.Event("input", { bubbles: true }));
  };
  model.addEventListener("input", updateAlias);
  toggleID.addEventListener("click", () => {
    const alternative = catalogAlternative(
      catalogProvider(),
      catalogID,
      model.value.trim(),
    );
    if (alternative) setRequestID(alternative.id);
  });
  modelList.addEventListener("change", () => {
    if (modelList.value) {
      catalogID = modelList.value;
      setRequestID(catalogRequestID(catalogProvider(), catalogID));
    }
  });
  updateAlias();
  let catalogRequest = 0;
  const status = element(doc, "div", "zaichat-pref-test-status");
  status.setAttribute("role", "status");
  const test = element(doc, "button") as HTMLButtonElement;
  test.id = "zaichat-pref-test";
  test.textContent = t("Test connection");
  const invalidateTest = () => {
    activeProbes.get(doc)?.abort();
    status.replaceChildren();
    status.classList.remove("zaichat-error");
  };
  const invalidateCatalog = () => {
    catalogRequest++;
    invalidateTest();
    modelList.hidden = true;
    modelList.replaceChildren();
    catalogID = model.value.trim();
    updateAlias();
    catalogStatus.textContent = "";
  };
  const refreshEndpoint = (changedPlatform = false) => {
    const previous = keyOrigin;
    keyOrigin = parseModelEndpoint(url.value)?.origin;
    if (changedPlatform || previous !== keyOrigin) clearKey();
    invalidateCatalog();
  };
  url.addEventListener("input", () => refreshEndpoint());
  url.addEventListener("change", () => refreshEndpoint());
  removeKey.addEventListener("click", () => {
    clearKey();
    invalidateCatalog();
  });
  key.addEventListener("input", () => {
    if (key.value) savedKey = "";
    updateKeyControls();
    invalidateCatalog();
  });
  fetchModels.addEventListener("click", async () => {
    const request = ++catalogRequest;
    fetchModels.disabled = true;
    catalogStatus.textContent = t("加载中…");
    try {
      const current = connection();
      const ids = await (services.catalog ?? fetchModelCatalog)(
        current.baseURL,
        current.apiKey,
        current.apiKeyOrigin,
      );
      if (request !== catalogRequest || !root.isConnected) return;
      modelList.replaceChildren();
      for (const id of ["", ...ids]) {
        const option = element(doc, "option") as HTMLOptionElement;
        option.value = id;
        option.textContent = id || t("请选择模型");
        modelList.append(option);
      }
      modelList.value = ids.includes(catalogID) ? catalogID : "";
      modelList.hidden = false;
      catalogStatus.textContent = t(
        "{count} models; save after choosing. Chat/tool support is not guaranteed.",
        { count: ids.length },
      );
    } catch (error) {
      if (request === catalogRequest)
        catalogStatus.textContent = t((error as Error).message);
    } finally {
      fetchModels.disabled = false;
    }
  });
  const protocol = element(doc, "select") as HTMLSelectElement;
  for (const [value, label] of [
    ["auto", t("Auto")],
    ["native-tools", t("Native tools")],
    ["json-actions", t("Strict JSON actions")],
  ]) {
    const option = element(doc, "option") as HTMLOptionElement;
    option.value = value;
    option.textContent = label;
    protocol.append(option);
  }
  protocol.value = profile.protocol;
  const streaming = input(doc, "checkbox") as HTMLInputElement;
  streaming.checked = profile.streaming;
  const reasoning = input(doc, "checkbox") as HTMLInputElement;
  reasoning.id = "zaichat-pref-reasoning-enabled";
  reasoning.checked = profile.reasoningEnabled;
  const reasoningMode = element(doc, "select") as HTMLSelectElement;
  reasoningMode.id = "zaichat-pref-reasoning-mode";
  for (const [value, label] of reasoningModes) {
    const option = element(doc, "option") as HTMLOptionElement;
    option.value = value;
    option.textContent = t(label);
    reasoningMode.append(option);
  }
  reasoningMode.value = profile.reasoningMode || "auto";
  const effort = element(doc, "select") as HTMLSelectElement;
  effort.id = "zaichat-pref-reasoning-effort";
  const updateEffortOptions = () => {
    const capabilities = resolveProviderCapabilities({
      baseURL: url.value,
      model: model.value.trim(),
      reasoningMode: reasoningMode.value as ModelProfile["reasoningMode"],
      provider: platform.value as ModelProfile["provider"],
    });
    const previous = effort.value || profile.reasoningEffort;
    effort.replaceChildren();
    reasoning.disabled = !capabilities.supportsThinking;
    effort.disabled = !capabilities.supportsReasoningEffort || !reasoning.checked;
    for (const value of capabilities.reasoningEffortValues.length
      ? capabilities.reasoningEffortValues
      : [["low", "medium", "high", "max"].includes(previous) ? previous : "medium"]) {
      const option = element(doc, "option") as HTMLOptionElement;
      option.value = value;
      option.textContent = t(
        capabilities.supportsReasoningEffort ? value : "Provider default",
      );
      effort.append(option);
    }
    effort.value = Array.from(effort.options).some(
      (option) => (option as HTMLOptionElement).value === previous,
    )
      ? previous
      : capabilities.reasoningEffortValues.includes("high")
        ? "high"
        : capabilities.reasoningEffortValues[0] || "medium";
  };
  url.addEventListener("input", updateEffortOptions);
  model.addEventListener("input", updateEffortOptions);
  platform.addEventListener("change", () => {
    const preset = providerPresets.find((entry) => entry.id === platform.value);
    if (preset?.baseURL) {
      url.value = preset.baseURL;
      model.value = preset.model;
      name.value = t(preset.label);
      reasoningMode.value = "auto";
      apiStyle.value = "auto";
      reasoning.checked = false;
    }
    refreshEndpoint(true);
    updateEffortOptions();
  });
  model.placeholder = t("Enter a model ID or Ark deployment ID");
  url.title = t(
    "Use the endpoint for your region/workspace. Platform templates clear the unsaved key; saved profiles remain available.",
  );
  reasoningMode.addEventListener("change", updateEffortOptions);
  reasoning.addEventListener("change", updateEffortOptions);
  updateEffortOptions();
  const system = element(doc, "textarea") as HTMLTextAreaElement;
  system.rows = 5;
  system.value = String(getPref("systemPrompt") || "");
  const tools = input(
    doc,
    "number",
    String(Math.max(64, Number(getPref("maxToolCalls") || 80))),
  );
  tools.min = "64";
  tools.max = "100";
  const developerDiagnostics = input(doc, "checkbox") as HTMLInputElement;
  developerDiagnostics.checked = Boolean(getPref("developerDiagnostics"));
  const attachments = input(doc, "number", String(getPref("maxAttachments") || 20));
  attachments.min = "1";
  attachments.max = "50";
  const requestTimeout = input(doc, "number", String(profile.timeoutMs / 1000));
  requestTimeout.min = "5";
  requestTimeout.max = "600";
  requestTimeout.title = t(
    "Stream idle timeout. Reasoning requests wait at least 180 seconds initially; total duration is bounded to at least 600 seconds.",
  );
  const contextBudget = input(doc, "number", String(profile.contextBudgetChars));
  contextBudget.min = "10000";
  contextBudget.max = "500000";
  contextBudget.step = "1000";
  const evidenceBudget = input(doc, "number", String(profile.evidenceBudgetChars));
  evidenceBudget.min = "5000";
  evidenceBudget.max = "300000";
  evidenceBudget.step = "1000";
  const semanticEnabled = input(doc, "checkbox") as HTMLInputElement;
  semanticEnabled.checked = getPref("semanticEnabled") !== false;
  const semanticEnrichAbstracts = input(doc, "checkbox") as HTMLInputElement;
  semanticEnrichAbstracts.checked = Boolean(getPref("semanticEnrichAbstracts"));
  const semanticArtifactRoot = input(
    doc,
    "text",
    String(getPref("semanticArtifactRoot") || ""),
  );
  semanticArtifactRoot.placeholder = t("Default: Zotero profile/zaichat");
  const saveNotice = element(doc, "span", "zaichat-save-notice");
  saveNotice.setAttribute("role", "status");
  const markDirty = () => {
    if (saveNotice.dataset.state === "dirty") return;
    saveNotice.dataset.state = "dirty";
    saveNotice.textContent = t("Unsaved changes");
  };
  removeKey.addEventListener("click", markDirty);
  const fieldGrid = (rows: [string, HTMLElement, HTMLElement?][]) => {
    const grid = element(doc, "div", "zaichat-pref-grid");
    for (const [label, control, field = control] of rows) {
      const labelElement = element(doc, "label");
      labelElement.textContent = label;
      field.id ||= createID("zaichat-pref");
      labelElement.setAttribute("for", field.id);
      if (field !== displayMode) {
        field.addEventListener("input", markDirty);
        field.addEventListener("change", markDirty);
      }
      if (field.matches('input[type="checkbox"]')) {
        labelElement.className = "zaichat-pref-check";
        labelElement.prepend(field);
        grid.append(labelElement);
      } else {
        grid.append(labelElement, control);
      }
    }
    return grid;
  };
  const grid = fieldGrid([
    [t("Platform"), platform],
    [t("Profile name"), name],
    [t("API base URL"), url],
    [t("API key"), keyControls, key],
    [t("Request model ID"), modelControls, model],
  ]);
  const sections = element(doc, "div", "zaichat-pref-sections");
  sections.append(
    preferenceSection(
      doc,
      "connection",
      t("API, tools and reasoning"),
      fieldGrid([
        [t("API type"), apiStyle],
        [t("Protocol"), protocol],
        [t("Streaming"), streaming],
        [t("Reasoning parameter"), reasoningMode],
        [t("Enable reasoning"), reasoning],
        [t("Reasoning effort"), effort],
        [t("Response / stream idle timeout (seconds)"), requestTimeout],
      ]),
    ),
    preferenceSection(
      doc,
      "chat",
      t("Chat and limits"),
      fieldGrid([
        [t("聊天显示方式（立即生效）"), displayMode],
        [t("System prompt"), system],
        [t("Emergency tool-call fuse"), tools],
        [t("Max attachments"), attachments],
        [t("Developer diagnostics"), developerDiagnostics],
        [t("Context budget (characters)"), contextBudget],
        [t("Evidence budget (characters)"), evidenceBudget],
      ]),
    ),
    preferenceSection(
      doc,
      "search",
      t("Semantic search settings"),
      fieldGrid([
        [t("Enable local semantic search"), semanticEnabled],
        [t("Fetch missing abstracts for semantic indexing"), semanticEnrichAbstracts],
        [t("Optional model storage directory"), semanticArtifactRoot],
      ]),
    ),
  );
  const disclosure = element(doc, "p", "zaichat-muted");
  disclosure.textContent = t(
    "The API key is stored in Zotero preferences and is not protected by an operating-system keychain. Queries, selected context, candidate metadata, and bounded snippets are sent only to the configured model service. Complete attachments and the Zotero database are never uploaded wholesale.",
  );
  const save = element(doc, "button") as HTMLButtonElement;
  save.id = "zaichat-pref-save";
  save.textContent = t("Save settings");
  const connectionProfile = (): ModelProfile => ({
    ...profile,
    displayName: name.value,
    provider: platform.value as ModelProfile["provider"],
    apiStyle: apiStyle.value as ModelProfile["apiStyle"],
    ...connection(),
    model: model.value.trim(),
    protocol: protocol.value as ModelProfile["protocol"],
    streaming: streaming.checked,
    reasoningMode: reasoningMode.value as ModelProfile["reasoningMode"],
    reasoningEnabled: reasoning.checked,
    reasoningEffort: effort.value as ModelProfile["reasoningEffort"],
    timeoutMs: Math.max(
      5000,
      Math.min(600000, Number(requestTimeout.value) * 1000 || 45000),
    ),
  });
  save.addEventListener("click", () => {
    try {
      const updated = {
        ...connectionProfile(),
        contextBudgetChars: Math.max(
          10000,
          Math.min(500000, Number(contextBudget.value) || 100000),
        ),
        evidenceBudgetChars: Math.max(
          5000,
          Math.min(300000, Number(evidenceBudget.value) || 60000),
        ),
      };
      writeModelProfiles(
        readModelProfiles()
          .filter((entry) => entry.id !== updated.id)
          .concat(updated),
      );
      if (
        !readEditableModelProfiles().some(
          (entry) => entry.id === getPref("defaultModelProfileID"),
        )
      )
        setPref("defaultModelProfileID", updated.id);
      savedKey = updated.apiKey;
      refreshLabels();
      hadKey = Boolean(savedKey);
      key.value = "";
      updateKeyControls();
      defaultProfile.disabled = updated.id === getPref("defaultModelProfileID");
      defaultProfile.textContent = t(
        defaultProfile.disabled ? "Default profile" : "Set as default",
      );
      (Zotero as any).ZaiChat?.data?.manager?.settingsChanged();
      setPref("systemPrompt", system.value);
      setPref("maxToolCalls", Math.max(64, Math.min(100, Number(tools.value) || 80)));
      setPref(
        "maxAttachments",
        Math.max(1, Math.min(50, Number(attachments.value) || 20)),
      );
      setPref("developerDiagnostics", developerDiagnostics.checked);
      setPref("semanticEnabled", semanticEnabled.checked);
      setPref("semanticEnrichAbstracts", semanticEnrichAbstracts.checked);
      setPref("semanticArtifactRoot", semanticArtifactRoot.value.trim());
      const semanticManager = (Zotero as any).ZaiChat?.data?.semanticManager;
      if (semanticManager)
        void (
          semanticEnabled.checked ? semanticManager.start() : semanticManager.stop()
        ).catch((error: unknown) =>
          Zotero.logError(error instanceof Error ? error : new Error(String(error))),
        );
      saveNotice.dataset.state = "saved";
      saveNotice.textContent = t("ZaiChat settings saved.");
    } catch (error) {
      saveNotice.dataset.state = "dirty";
      saveNotice.textContent = t("Unsaved changes");
      win.alert(error instanceof Error ? t(error.message) : t("设置保存失败。"));
    }
  });
  for (const field of [apiStyle, protocol, streaming, reasoningMode, reasoning, effort])
    field.addEventListener("change", invalidateTest);
  for (const field of [model, requestTimeout])
    field.addEventListener("input", invalidateTest);
  test.addEventListener("click", async () => {
    if (activeProbes.has(doc)) {
      invalidateTest();
      status.textContent = t("Test cancelled.");
      return;
    }
    invalidateTest();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const finish = () => {
      if (activeProbes.get(doc) !== controller) return;
      activeProbes.delete(doc);
      win.removeEventListener("unload", cancel);
      test.textContent = t("Test connection");
    };
    activeProbes.set(doc, controller);
    controller.signal.addEventListener("abort", finish, { once: true });
    win.addEventListener("unload", cancel, { once: true });
    test.textContent = t("Cancel test");
    try {
      const current = connectionProfile();
      if (!current.baseURL || !current.model)
        throw new Error("Enter an API base URL and model first.");
      if (!current.apiKey && !isLocalURL(new URL(current.baseURL)))
        throw new Error("Enter an API key first.");
      (Zotero as any).ZaiChat?.data?.manager?.clearCapability?.(current.id);
      const show = (checks: ProviderProbeCheck[], step?: string) => {
        if (controller.signal.aborted || !status.isConnected) return;
        const heading = element(doc, "strong");
        heading.textContent = current.model;
        const mode = element(doc, "div", "zaichat-probe-mode");
        for (const label of [
          resolveAPIStyle(current) === "responses" ? "Responses" : "Chat Completions",
          t(current.streaming ? "Streaming requested" : "Non-streaming"),
          t(
            current.protocol === "json-actions"
              ? "Strict JSON actions"
              : "Native tools",
          ),
        ]) {
          const part = element(doc, "span");
          part.textContent = label;
          mode.append(part);
        }
        status.replaceChildren(heading, mode);
        for (const check of checks) {
          const row = element(doc, "div", "zaichat-probe-row");
          const badge = element(doc, "strong");
          badge.dataset.status = check.status;
          badge.textContent = t(check.status);
          const body = element(doc, "span");
          body.textContent =
            t(check.name) + (check.detail ? " · " + t(check.detail) : "");
          row.append(badge, body);
          status.append(row);
        }
        const note = element(doc, "div");
        if (step) note.textContent = t("Testing…") + " " + t(step);
        else if (checks.some((c) => c.name === "API" && c.status === "FAIL"))
          note.textContent = t("Check the endpoint, access and request model ID.");
        else if (
          current.protocol !== "json-actions" &&
          checks.some(
            (c) =>
              ["Tool calls", "Tool round-trip"].includes(c.name) && c.status === "FAIL",
          )
        )
          note.textContent = t(
            "For services without native tools, select Strict JSON actions and test again.",
          );
        if (note.textContent) status.append(note);
      };
      const checks = await (services.probe ?? probeProviderCapabilities)(current, {
        signal: controller.signal,
        onProgress: (step, completed) => show(completed, step),
      });
      show(checks);
    } catch (error) {
      if (controller.signal.aborted) return;
      status.classList.add("zaichat-error");
      status.textContent =
        error instanceof Error ? t(error.message) : t("Connection test failed.");
    } finally {
      finish();
    }
  });
  const actions = element(doc, "div", "zaichat-pref-actions zaichat-settings-actions");
  actions.append(save, test, saveNotice);
  const semantic = renderSemanticControls(win, t);
  root.append(profileControls, grid, sections, disclosure, actions, status, semantic);
}

function preferenceSection(
  doc: Document,
  id: string,
  label: string,
  ...children: HTMLElement[]
) {
  const section = element(doc, "details", "zaichat-pref-section");
  section.id = "zaichat-pref-section-" + id;
  const summary = element(doc, "summary");
  summary.textContent = label;
  section.append(summary, ...children);
  return section;
}

function renderSemanticControls(
  win: Window,
  t: ReturnType<typeof hostMenuText>,
): HTMLElement {
  const doc = win.document;
  const section = element(doc, "section", "zaichat-semantic-settings");
  const heading = element(doc, "h2");
  heading.textContent = t("Local semantic index");
  const status = element(doc, "pre", "zaichat-semantic-status");
  status.textContent = t("Checking local runtime, model, and index…");
  const actions = element(doc, "div", "zaichat-pref-actions");
  const manager = (Zotero as any).ZaiChat?.data?.semanticManager;
  let busy = false;
  const refresh = async () => {
    if (!manager || busy) return;
    try {
      status.classList.remove("zaichat-error");
      status.textContent = semanticStatusText(await manager.inspect());
    } catch (error) {
      status.classList.add("zaichat-error");
      status.textContent = error instanceof Error ? error.message : String(error);
    }
  };
  const action = (
    label: string,
    operation: () => Promise<unknown>,
    confirmation?: string,
  ) => {
    const button = element(doc, "button") as HTMLButtonElement;
    button.textContent = label;
    button.disabled = !manager;
    button.addEventListener("click", async () => {
      if ((Zotero as any).ZaiChat?.data?.semanticModelInstaller?.busy) {
        status.textContent = t("请先等待模型部署完成或取消下载。");
        return;
      }
      if (confirmation && !(win as any).confirm(confirmation)) return;
      busy = true;
      for (const child of Array.from(actions.children))
        (child as HTMLButtonElement).disabled = true;
      status.textContent = `${label}…`;
      try {
        await operation();
        status.classList.remove("zaichat-error");
      } catch (error) {
        status.classList.add("zaichat-error");
        status.textContent = error instanceof Error ? error.message : String(error);
      } finally {
        busy = false;
        for (const child of Array.from(actions.children))
          (child as HTMLButtonElement).disabled = !manager;
        await refresh();
      }
    });
    actions.append(button);
  };
  action(t("Refresh"), async () => undefined);
  action(t("Start"), () => manager.start());
  action(t("Pause"), () => manager.pauseIndexing());
  action(t("Resume"), () => manager.resumeIndexing());
  action(t("Cancel"), () => manager.cancelIndexing());
  action(t("Rebuild index"), () => manager.rebuildIndex());
  action(
    t("Clear index"),
    () => manager.clearIndex(true),
    t(
      "Clear the local semantic index? The Zotero database and library items will not be modified.",
    ),
  );
  action(
    t("Delete all semantic data"),
    () => manager.deleteAllSemanticData(true),
    t(
      "Delete the local embedding runtime, model, and semantic index? Zotero library data will not be modified.",
    ),
  );
  const note = element(doc, "p", "zaichat-muted");
  note.textContent = t(
    "The semantic database is stored separately from Zotero. Indexing includes paper titles, abstracts, and tags only. Optional abstract completion sends exact DOIs (not PDFs, notes, or Zotero keys) to OpenAlex, verifies the returned title, and stores the result only in ZaiChat semantic data; use Rebuild index after changing it. Changing the model storage directory takes effect after Zotero restarts.",
  );
  const distributionNotice = element(doc, "p", "zaichat-muted");
  distributionNotice.textContent = t(
    "Windows x64 runtime is bundled. Choose and deploy a model below for first use; Start only starts installed components. Model switching takes effect after restart. Lexical retrieval remains available during initial indexing.",
  );
  section.append(
    heading,
    preferenceSection(
      doc,
      "deployment",
      t("Model deployment"),
      distributionNotice,
      renderSemanticModelControls(win),
    ),
    status,
    actions,
    note,
  );
  if (!manager) status.textContent = t("Semantic manager is unavailable.");
  else void refresh();
  return section;
}

function semanticStatusText(value: SemanticDataStatus): string {
  const t = hostMenuText();
  const progress = value.subsystem.indexing;
  const progressText = progress
    ? t(
        progress.state === "completed"
          ? "{done} indexed items, {vectors} vectors"
          : "{done}/{total} items, {vectors} vectors",
        {
          done: progress.completedItems,
          total: progress.totalItems,
          vectors: progress.vectorCount,
        },
      )
    : t("not started");
  return [
    `${t("State")}: ${t(value.subsystem.state)}${value.subsystem.failure ? ` — ${value.subsystem.failure}` : ""}`,
    `${t("Runtime")}: ${value.runtime.verified ? t("ready") : t("not installed")}`,
    `${t("Model")}: ${value.model.verified ? t("ready") : t("not installed")} (${value.modelFingerprint.modelID})`,
    `${t("Index")}: ${progressText}`,
    `${t("Disk usage")}: ${formatBytes(value.totalDiskUsage)}`,
    `${t("Model location")}: ${value.model.location}`,
  ].join("\n");
}

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB"];
  const index = Math.min(
    units.length - 1,
    Math.floor(Math.log(value) / Math.log(1024)),
  );
  return `${(value / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function element(doc: Document, tag: string, className?: string): HTMLElement {
  const result = doc.createElementNS(
    "http://www.w3.org/1999/xhtml",
    tag,
  ) as HTMLElement;
  if (className) result.setAttribute("class", className);
  return result;
}

function input(doc: Document, type: string, value = ""): HTMLInputElement {
  const result = element(doc, "input") as HTMLInputElement;
  result.type = type;
  result.value = value;
  return result;
}
