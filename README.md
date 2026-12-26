# ZaiChat

**English** | [简体中文](README.zh-CN.md)

Search your Zotero library in everyday language, check numbered citations against the evidence, then select papers for a follow-up. You can start with titles and abstracts **without building a vector index**.

[Download beta.60 XPI](https://github.com/booknary/zaichat/releases/download/v0.8.0-beta.60/zaichat-0.8.0-beta.60.xpi) · [Download video (1080p)](https://github.com/booknary/zaichat/releases/download/v0.8.0-beta.60/zaichat-beta60-guide-zh-CN-1080p-newvoice.mp4) · [Release notes](https://github.com/booknary/zaichat/releases/tag/v0.8.0-beta.60) · [Provider setup](docs/provider-compatibility.md)

### Video walkthrough · From a clue to a citation

https://github.com/user-attachments/assets/b7c83188-d467-4498-a037-dfc40addebaa

**03:12 · AI-generated Mandarin narration and Chinese captions** · 00:18 Setup · 00:42 Vector search · 01:08 Local indexing · 01:55 Search and compare

The walkthrough uses fictional papers and simulates deployment, indexing and answers. Local indexing is optional. See the illustrated guide below for instructions in English.

Zotero 9–10.0. The optional local semantic runtime requires Windows x64 CPU.

## Install and open ZaiChat

1. Download `zaichat-0.8.0-beta.60.xpi`. In **Tools → Plugins**, open the gear menu, choose **Install Plugin From File…** and select the XPI. Restart if prompted. When upgrading, you can keep your existing index.
2. In **Settings → ZaiChat**, choose a provider and enter its API base URL, key and chat model ID. Save the profile and test the connection. Options include DeepSeek, Alibaba Cloud Bailian, Volcano Ark, OpenAI and compatible services. Tests and chats may incur fees. A remote provider receives your question and relevant library excerpts. Check that you can share them before sending.
3. Click the toolbar icon or press **Ctrl/Cmd + Shift + J**. Click the model name in the header to switch saved profiles. To change the startup default, open **Model options**, select **Use as default on startup** and save.

<details>
<summary>Model switcher and connection tips</summary>

<img src="docs/screenshots/beta57/en-model.png" width="480" alt="Saved models grouped by provider with a current checkmark and a separate default label">

Search appears when you have more than four profiles. Changing reasoning settings updates the selected profile. Expand **API, tools and reasoning** in settings for protocol options. A model in a catalog may lack chat or tool support. Check the region, endpoint and request model ID against the [provider guide](docs/provider-compatibility.md). Use a direct HTTPS endpoint for remote services. HTTP is available on loopback.

</details>

## Walkthrough · Find two papers and compare their evidence

These beta.57 screenshots replay real model answers in Zotero using an isolated copy of one collection with 66 public bibliographic records and available abstracts. The demo excludes PDFs and private notes. The interface is in English and the original questions and answers are in Chinese. The prompts below are translations you can adapt. Some controls have moved in beta.60.

### 1. Limit the search to one collection

Select a collection in Zotero. The example uses **2-Publux-文献阅读**. Above the chat input choose **Scope: My Library → Use current collection (direct members)**. Verify the name. Subcollections are excluded. If you change collections in Zotero, select the scope again to update it.

> Find two papers in this collection about polyploidy and environmental change. Using just the abstracts, summarize each in one sentence and cite the sources.

<img src="docs/screenshots/beta57/en-scope.png" width="540" alt="Collection selected in the scope menu above the first question">

**Scope** controls where the plugin searches. The **+** button adds context to one message. Sending clears those checkmarks. The scope stays active, and earlier messages may still be included in follow-ups.

### 2. Send the question and check the citations

Click **Send**. This example returned papers by Chen and Chang. Click **[1]** to open the first paper's evidence. Check whether the card shows an abstract, full-text excerpts or metadata only. The cards appear beside the answer on a wide screen and below it on a narrow one. Click **Back to citation** to resume reading.

![Real answer with two numbered citations and two paper cards](docs/screenshots/beta57/en-chat.png)

The quick task visible in the input applies to the next message. The **Search record** can show more previewed papers than cited papers. This answer uses two abstracts. Use **Locate** or **Open** to check a record or an available attachment.

### 3. Compare only those papers

With five or more papers in an answer, filter by title or citation number. Filtering keeps earlier selections and the original citation numbers. Clear the search box and check **Selected only** to review all the papers you picked.

The screenshot shows the selection before you click. Check both cards and click **Compare** above the cards. The **Compare papers** quick task near the input does not restrict the search on its own. Verify the scope shows two selected papers. ZaiChat fills an empty draft and preserves existing text. Edit the draft and send when ready.

> Compare these two abstracts. Which statements describe observations and which are the authors' interpretations? Give two sentences per paper and cite the sources.

<img src="docs/screenshots/beta57/en-compare.png" width="510" alt="Two selected papers with Ask about selection and Compare controls">

Here, the second paper discusses the first study. Check whether two papers represent independent observations. For one paper, use **Ask about selection**. To search more broadly, reset the scope to the collection or **My Library**. Clearing a quick task leaves the scope in place.

### 4. Keep the result

Use **Copy answer** to include sources. To create a child note, choose **Save as note**, select the parent paper, review the preview and confirm. Saving makes no model call and can be undone.

To find a question or answer in this chat, click the magnifying glass or press **Ctrl/Cmd + F** while the chat has focus. Use **Enter** or **Shift + Enter** to move between matches and **Esc** to close. While reading earlier messages, use **↓ Latest** to resume following replies.

Open **Chat history** at the upper left to search across chats. Use **⋯** to pin, rename, export Markdown or delete a conversation. Drafts stay separate while switching chats in the same view. Save important text before closing the window.

## What it does

- **Find remembered papers:** bilingual query planning, lexical and local semantic
  recall, candidate verification, and bounded indexed-fulltext evidence.
- **Read and compare:** selected paper abstracts, notes, annotations, and bounded
  attachment passages; multiple attachments including supplementary PDFs when their
  Zotero text caches are readable. Missing/partial indexes are disclosed.
- **Check sources:** inline citation buttons, one evidence group per paper,
  collapsed passages, collection-first Locate, and attachment opening.
- **Ask about RSS feeds:** read feed titles/abstracts directly, without adding feed
  entries to the personal-library semantic index. Date basis and coverage matter.
- **Choose context explicitly:** selected items/collections and available reader
  context are suggestions only; check them to include them in a request.
- **Manage conversations:** history, editing/rerunning, retry/stop, Markdown export
  with a save dialog, model/effort selection, and provider-reported token usage.
- **Approve limited writes:** create child notes, add tags, or relate papers. These
  require approval; undo is conflict-checked. No autonomous collection reorganization.
- **Choose sidebar or window:** switch display mode without discarding a draft.

## Optional local semantic search

In **Settings → ZaiChat**, expand **Semantic search settings**, check **Enable local semantic search** and click **Save settings**. Under **Local semantic index**, expand **Model deployment**, select a model, then choose **Download, verify and select** and confirm the download.
The Windows x64 worker is bundled; **users do not install Python or start a server**.
Model files are downloaded separately from the pinned Hugging Face model versions
through **hf-mirror.com**, verified by size/SHA-256, and embedding-self-tested.
Restart after switching models. Build the initial index once; supported new/edited
paper metadata is synchronized automatically while enabled, with startup reconciliation.

| Model                 | Dimensions | Approx. download | Status                                                           |
| --------------------- | ---------: | ---------------: | ---------------------------------------------------------------- |
| multilingual-e5-small |        384 |          472 MiB | Recommended starting point                                       |
| multilingual-e5-base  |        768 |         1.05 GiB | Experimental; full-weight deployment regression pending          |
| multilingual-e5-large |       1024 |         2.10 GiB | Experimental; more RAM/disk/time; full-weight regression pending |

The settings show exact size/location, progress, pause/resume/cancel, rebuild and
clear actions. Extra temporary disk space and RAM are needed. Indexing covers
**title, abstract and tags**, not an embedding of every PDF/note/annotation. Each
model has its own index; switching does not delete previous models/indexes.

- Optional model storage can be outside the profile; restart after changing it.
- **Clear index** removes vectors, not the installed model.
- **Delete all semantic data** removes ZaiChat's managed runtime, models and index,
  not Zotero papers. Reinstall/download again before semantic use.
- Optional missing-abstract completion contacts OpenAlex using DOI, validates the
  title and stores the result in ZaiChat data, not Zotero's abstract field.
- No GPU mode. The bundled semantic runtime is Windows x64 only; macOS/Linux
  semantic deployment is not supported by this release.

## Privacy, limits and safety

Switching providers within a conversation can send earlier questions and answers to the new provider on your next request. Start a new chat to keep that context separate.

“Local-first” does **not** mean model requests are offline. Your configured chat
provider receives questions, selected context and bounded candidate/evidence text.
Zotero stores API keys in preferences outside the OS credential vault. A saved key stays hidden in the form. Re-enter the key after changing the provider, URL scheme, host or port.
No key, personal conversations, index or model weights are distributed in the XPI.

Conversations live in `<Zotero profile>/zaichat/conversations/`; semantic data is
plugin-owned and separate from Zotero's internal database. Conversations are
retained until deleted. Diagnostics, exported Markdown and answers can contain
library content: inspect them before sharing. Full attachments/database files are
not uploaded wholesale. Model downloads contact the mirror; optional abstract
completion contacts OpenAlex. No web-literature discovery is provided.

Answers are fallible. Citation/quote checks and conservative negative/causal
language guards are **not** a scientific fact checker. An unsuccessful bounded
search does not prove absence. Token totals include retained provider reports,
not every failed/unreported request and not a billing estimate. No automatic
classification, collection creation/reorganization or metadata editing is included.

## Development

Use Node.js 24 or a compatible supported Node version:

On Windows, clone with `git -c core.longpaths=true clone https://github.com/booknary/zaichat.git`
because some upstream license-notice paths are long. This sets no system policy.

```sh
npm install
npm run lint:check
npm run typecheck
npm test
npm run build
```

For native tests, point `ZOTERO_PLUGIN_ZOTERO_BIN_PATH` to your Zotero executable
and run `npm run test:zotero`. Tests use `.scaffold/test/profile`, **not your real
profile**. The opt-in documentation fixture uses synthetic records and no API calls.
The source snapshot includes the pinned worker/license resources; the build checks
them before reuse. Do not substitute a different executable with the same name.
Rebuilding the worker is a separate, dependency-locked release-engineering task.
Build output is `.scaffold/build/zaichat-<version>.xpi`; versioned backups go to
`releases/`. Updates are manual in this release; no automatic-update feed is enabled.

Zotero 10.0.10 is the native validation target; Zotero 9 compatibility is retained
with fallback/unit coverage. Small's deployment and index foundation have existing
regression coverage; every model/provider/platform combination is not certified.

## License

Original ZaiChat code: [MIT](LICENSE). Bundled runtime dependencies retain their
own licenses/notices under `addon/content/runtime/licenses/` and
`THIRD_PARTY_NOTICES.txt`. Embedding weights are downloaded separately under their
upstream model terms. Obsidian Copilot and Beaver informed interaction/architecture
ideas; their AGPL source/assets are not included or relicensed as MIT.
