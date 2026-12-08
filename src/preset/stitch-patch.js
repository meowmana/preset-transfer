import { cloneDeep, ensureUniqueIdentifier } from '../core/utils.js';
import { ensureNewVersionFields } from './new-version-fields.js';
import { getOrCreateDummyCharacterPromptOrder } from './prompt-order-utils.js';
import { buildEntrySignature, getNameMatchKey } from './entry-match-utils.js';
import { getStitchId, isStitchEntry, readPresetTransferMeta } from './stitch-meta.js';
import { carryReasoningBinding, readReasoningBinding } from './reasoning-carry.js';

const DUMMY_CHARACTER_ID = 100001;
const STITCH_PATCH_SCHEMA_VERSION = 1;

function sanitizePromptForSave(prompt) {
  const cleaned = ensureNewVersionFields(prompt);
  const next = { ...cleaned };

  if (Array.isArray(next.injection_trigger)) {
    next.injection_trigger = [...next.injection_trigger];
  }

  next.injection_depth ??= 4;
  next.system_prompt = Boolean(next.system_prompt);
  next.marker = Boolean(next.marker);
  next.forbid_overrides = Boolean(next.forbid_overrides);

  delete next.enabled;
  delete next.orderIndex;
  delete next.isNewEntry;
  delete next.isUninserted;
  delete next.hiddenInDefaultMode;
  delete next.ptKey;

  return next;
}

function compressPromptForSnapshot(prompt) {
  const essential = {
    identifier: prompt.identifier,
    name: prompt.name,
    role: prompt.role,
    content: prompt.content,
    injection_position: prompt.injection_position,
    injection_depth: prompt.injection_depth,
    system_prompt: prompt.system_prompt,
    marker: prompt.marker,
    forbid_overrides: prompt.forbid_overrides,
  };

  if (Array.isArray(prompt.injection_trigger) && prompt.injection_trigger.length > 0) {
    essential.injection_trigger = prompt.injection_trigger;
  }

  if (prompt.pt_meta) {
    essential.pt_meta = prompt.pt_meta;
  }

  return essential;
}

function getDummyCharacterPromptOrder(presetData) {
  if (!presetData || !Array.isArray(presetData.prompt_order)) return null;
  return presetData.prompt_order.find(order => order && order.character_id === DUMMY_CHARACTER_ID) ?? null;
}

function buildPromptMapByIdentifier(presetData) {
  const map = new Map();
  const prompts = Array.isArray(presetData?.prompts) ? presetData.prompts : [];
  for (const prompt of prompts) {
    if (prompt && prompt.identifier) {
      map.set(prompt.identifier, prompt);
    }
  }
  return map;
}

function buildAnchorDescriptor(prompt) {
  if (!prompt || !prompt.identifier) return null;
  return {
    identifier: String(prompt.identifier),
    nameKey: getNameMatchKey(prompt.name),
    signature: buildEntrySignature(prompt),
    role: prompt.role ?? 'system',
    name: typeof prompt.name === 'string' ? prompt.name : '',
  };
}

function createAnchorMatcher(targetData) {
  const targetPromptMap = buildPromptMapByIdentifier(targetData);
  const targetOrder = getOrCreateDummyCharacterPromptOrder(targetData);
  const targetOrderIds = new Set((targetOrder?.order ?? []).map(o => o && o.identifier).filter(Boolean));

  const byNameKey = new Map();
  const bySignature = new Map();

  for (const identifier of targetOrderIds) {
    const prompt = targetPromptMap.get(identifier);
    if (!prompt || !prompt.identifier) continue;
    if (isStitchEntry(prompt)) continue;

    const nameKey = getNameMatchKey(prompt.name);
    if (nameKey) {
      if (!byNameKey.has(nameKey)) byNameKey.set(nameKey, []);
      byNameKey.get(nameKey).push(prompt.identifier);
    }

    const signature = buildEntrySignature(prompt);
    if (signature) {
      if (!bySignature.has(signature)) bySignature.set(signature, []);
      bySignature.get(signature).push(prompt.identifier);
    }
  }

  function resolve(anchor) {
    if (!anchor) return null;

    const rawId = anchor?.identifier;
    if (rawId && targetOrderIds.has(rawId)) {
      const p = targetPromptMap.get(rawId);
      if (p && !isStitchEntry(p)) return rawId;
    }

    const nameKey = anchor?.nameKey;
    if (nameKey && byNameKey.has(nameKey)) {
      const candidates = byNameKey.get(nameKey);
      if (Array.isArray(candidates) && candidates.length) {
        if (candidates.length === 1) return candidates[0];
        const role = anchor?.role;
        if (role) {
          const roleMatch = candidates.find(id => targetPromptMap.get(id)?.role === role);
          if (roleMatch) return roleMatch;
        }
        return candidates[0];
      }
    }

    const signature = anchor?.signature;
    if (signature && bySignature.has(signature)) {
      const candidates = bySignature.get(signature);
      if (Array.isArray(candidates) && candidates.length) return candidates[0];
    }

    return null;
  }

  return { resolve };
}

function readBaibaiStore(presetData) {
  const store = presetData?.extensions?.baibaiToolkit?.presetPromptGroups;
  if (!store || !Array.isArray(store.groups)) return null;
  if (!store.prompts || typeof store.prompts !== 'object') store.prompts = {};
  return store;
}

// 只有本工具分组（成员表）、没有柏宝箱登记的预设：照它搭一份柏宝箱形状的登记表。柏宝箱头回载入这种预设时就是照成员表搭组的
function storeFromEntryGrouping(presetData) {
  const list = presetData?.extensions?.entryGrouping;
  if (!Array.isArray(list)) return null;
  const groups = [];
  const prompts = {};
  for (const g of list) {
    if (!Array.isArray(g?.memberIdentifiers) || g.id == null) continue;
    const id = String(g.id);
    groups.push({ id, name: String(g.name ?? '').trim() });
    for (const member of g.memberIdentifiers) prompts[member] ??= { groupId: id };
  }
  return groups.length ? { groups, prompts } : null;
}

function readGroupStore(presetData) {
  const baibai = readBaibaiStore(presetData);
  return baibai?.groups.length ? baibai : storeFromEntryGrouping(presetData);
}

function writeBackEntryGrouping(presetData, store, identifiers) {
  const list = presetData.extensions.entryGrouping;
  for (const g of store.groups) {
    if (!list.some(x => String(x?.id ?? '') === g.id)) list.push({ id: g.id, name: g.name, memberIdentifiers: [], mode: 'inclusive' });
  }
  for (const identifier of identifiers) {
    const groupId = store.prompts[identifier]?.groupId;
    if (!groupId) continue;
    for (const g of list) {
      if (!Array.isArray(g?.memberIdentifiers)) continue;
      g.memberIdentifiers = g.memberIdentifiers.filter(m => m !== identifier);
      if (String(g.id) === groupId) g.memberIdentifiers.push(identifier);
    }
  }
}

function getBaibaiGroupName(store, identifier) {
  if (!store) return '';
  const groupId = String(store.prompts?.[identifier]?.groupId ?? '');
  if (!groupId) return '';
  const group = store.groups.find(g => String(g?.id ?? '') === groupId);
  return group ? String(group.name ?? '').trim() : '';
}

function findGroupIdByName(store, name) {
  if (!store || !name) return '';
  const exact = store.groups.find(g => String(g?.name ?? '').trim() === name);
  const key = getNameMatchKey(name);
  const group = exact ?? (key ? store.groups.find(g => getNameMatchKey(String(g?.name ?? '')) === key) : null);
  return String(group?.id ?? '');
}

// 缝进来的条目进组：先找同名组；源预设里整组都是缝合条目的就照原样建组；否则跟正上方那条（顶上没有就跟正下方那条）
// 有柏宝箱登记就登记进柏宝箱，没有就进本工具分组的成员表
function tagStitchesIntoGroups(targetData, stitchGroups) {
  if (stitchGroups.size === 0) return 0;
  const found = readBaibaiStore(targetData);
  const baibai = found?.groups.length ? found : null;
  const store = baibai ?? storeFromEntryGrouping(targetData);
  if (!store) return 0;

  const groupIdOf = identifier => {
    const id = String(store.prompts[identifier]?.groupId ?? '');
    return id && store.groups.some(g => String(g?.id ?? '') === id) ? id : '';
  };
  const createGroup = name => {
    const maxOrder = store.groups.reduce((m, g) => Math.max(m, Number(g?.order) || 0), -1);
    const id = `pt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    store.groups.push({ id, name, order: maxOrder + 1, collapsed: false, enabled: true });
    return id;
  };
  const order = (getDummyCharacterPromptOrder(targetData)?.order ?? []).map(o => o?.identifier).filter(Boolean);

  let tagged = 0;
  order.forEach((identifier, index) => {
    if (!stitchGroups.has(identifier)) return;
    const { name, ownGroup } = stitchGroups.get(identifier);
    let groupId = findGroupIdByName(store, name);
    if (!groupId && name && ownGroup) groupId = createGroup(name);
    if (!groupId && index > 0) groupId = groupIdOf(order[index - 1]);
    if (!groupId && index === 0) {
      const next = order.find(id => !stitchGroups.has(id));
      if (next) groupId = groupIdOf(next);
    }
    if (!groupId) return;
    store.prompts[identifier] = { ...(store.prompts[identifier] || {}), groupId };
    tagged += 1;
  });
  if (!baibai) writeBackEntryGrouping(targetData, store, stitchGroups.keys());
  return tagged;
}

function chooseInsertIndex(targetOrderArray, run) {
  const prevIndex =
    run.prevAnchor ? targetOrderArray.findIndex(item => item && item.identifier === run.prevAnchor) : -1;
  const nextIndex =
    run.nextAnchor ? targetOrderArray.findIndex(item => item && item.identifier === run.nextAnchor) : -1;

  if (prevIndex !== -1 && nextIndex !== -1) {
    if (prevIndex < nextIndex) {
      return prevIndex + 1;
    }

    const distPrev = run.prevAnchorSourceIndex >= 0 ? run.startSourceIndex - run.prevAnchorSourceIndex : Infinity;
    const distNext = run.nextAnchorSourceIndex >= 0 ? run.nextAnchorSourceIndex - run.endSourceIndex : Infinity;
    if (distNext < distPrev) {
      return nextIndex;
    }
    return prevIndex + 1;
  }

  if (prevIndex !== -1) return prevIndex + 1;
  if (nextIndex !== -1) return nextIndex;
  return targetOrderArray.length;
}

// 缝合条目在目标同名组里站哪：紧挨着的作者条目还在就贴着它；认不出来时，原来在组尾的还放组尾、组头的放组头，中间的贴最近认得出的那条
function chooseIndexInGroup(targetOrderArray, memberIds, promptMap, stitch) {
  const members = targetOrderArray.map(o => o?.identifier).filter(id => memberIds.has(id));
  if (members.length === 0) return null;

  const find = anchor => {
    if (memberIds.has(anchor.identifier)) return anchor.identifier;
    const same = anchor.nameKey ? members.filter(id => getNameMatchKey(promptMap.get(id)?.name) === anchor.nameKey) : [];
    return same.find(id => promptMap.get(id)?.role === anchor.role) ?? same[0] ?? null;
  };
  const nearest = list => {
    for (let distance = 0; distance < list.length; distance++) {
      const identifier = find(list[distance]);
      if (identifier) return { identifier, distance };
    }
    return { identifier: null, distance: Infinity };
  };
  const at = identifier => targetOrderArray.findIndex(o => o?.identifier === identifier);
  const below = identifier => ({ index: at(identifier) + 1, after: true });
  const above = identifier => ({ index: at(identifier), after: false });

  const { groupBefore, groupAfter } = stitch;
  const prev = nearest(groupBefore);
  const next = nearest(groupAfter);
  if (prev.distance === 0) return below(prev.identifier);
  if (next.distance === 0) return above(next.identifier);
  if (groupAfter.length === 0) return below(members[members.length - 1]);
  if (groupBefore.length === 0) return above(members[0]);
  if (prev.identifier && prev.distance <= next.distance) return below(prev.identifier);
  if (next.identifier) return above(next.identifier);
  const skip = Math.round((groupBefore.length / (groupBefore.length + groupAfter.length)) * members.length);
  return skip > 0 ? below(members[skip - 1]) : above(members[0]);
}

function extractStitchPatch(presetData, options = {}) {
  const { includeUninserted = true, anchorWindowSize = 5, compressForSnapshot = false } = options;

  const promptMap = buildPromptMapByIdentifier(presetData);
  const sourceStore = readGroupStore(presetData);
  const groupsWithOtherEntries = new Set();
  if (sourceStore) {
    for (const [identifier, tag] of Object.entries(sourceStore.prompts ?? {})) {
      const p = promptMap.get(identifier);
      if (tag?.groupId && p && !isStitchEntry(p)) groupsWithOtherEntries.add(String(tag.groupId));
    }
  }
  const order = getDummyCharacterPromptOrder(presetData);
  const orderItems = Array.isArray(order?.order) ? order.order : [];

  const insertedIdentifiers = new Set(orderItems.map(o => o && o.identifier).filter(Boolean));
  const insertedStitchIds = new Set();

  for (const identifier of insertedIdentifiers) {
    const prompt = promptMap.get(identifier);
    if (!prompt) continue;
    if (!isStitchEntry(prompt)) continue;
    const stitchId = getStitchId(prompt);
    if (stitchId) insertedStitchIds.add(stitchId);
  }

  const groupIdOf = identifier => String(sourceStore?.prompts?.[identifier]?.groupId ?? '');
  const groupAnchorsAt = new Map();
  orderItems.forEach((item, index) => {
    const prompt = promptMap.get(item?.identifier);
    const groupId = groupIdOf(item?.identifier);
    if (!prompt || !groupId || isStitchEntry(prompt)) return;
    if (!groupAnchorsAt.has(groupId)) groupAnchorsAt.set(groupId, []);
    groupAnchorsAt.get(groupId).push({
      index,
      anchor: { identifier: String(prompt.identifier), nameKey: getNameMatchKey(prompt.name), role: prompt.role ?? 'system' },
    });
  });

  const runs = [];
  let lastAnchor = null;
  let lastAnchorSourceIndex = -1;
  let currentRun = null;
  const prevAnchorsWindow = [];

  for (let i = 0; i < orderItems.length; i++) {
    const item = orderItems[i];
    const identifier = item?.identifier;
    if (!identifier) continue;

    const prompt = promptMap.get(identifier);
    if (!prompt) continue;

    const isStitch = isStitchEntry(prompt);
    if (isStitch) {
      const stitchId = getStitchId(prompt);
      if (!stitchId) continue;

      if (!currentRun) {
        currentRun = {
          stitches: [],
          prevAnchor: lastAnchor,
          nextAnchor: null,
          prevAnchors: prevAnchorsWindow.slice().reverse(),
          nextAnchors: [],
          prevAnchorSourceIndex: lastAnchorSourceIndex,
          nextAnchorSourceIndex: -1,
          startSourceIndex: i,
          endSourceIndex: i,
        };
      }

      const groupAnchors = groupAnchorsAt.get(groupIdOf(identifier)) ?? [];
      currentRun.stitches.push({
        stitchId,
        groupBefore: groupAnchors.filter(a => a.index < i).map(a => a.anchor).reverse(),
        groupAfter: groupAnchors.filter(a => a.index > i).map(a => a.anchor),
        prompt: compressForSnapshot ? compressPromptForSnapshot(prompt) : cloneDeep(prompt),
        enabled: Boolean(item?.enabled),
        groupName: getBaibaiGroupName(sourceStore, identifier),
        groupOnlyStitches: !groupsWithOtherEntries.has(String(sourceStore?.prompts?.[identifier]?.groupId ?? '')),
      });
      currentRun.endSourceIndex = i;
      continue;
    }

    // Non-stitch entry: treat as anchor.
    if (currentRun) {
      const nextAnchors = [];
      for (let j = i; j < orderItems.length && nextAnchors.length < anchorWindowSize; j++) {
        const nextItem = orderItems[j];
        const nextIdentifier = nextItem?.identifier;
        if (!nextIdentifier) continue;
        const nextPrompt = promptMap.get(nextIdentifier);
        if (!nextPrompt) continue;
        if (isStitchEntry(nextPrompt)) continue;
        const anchor = buildAnchorDescriptor(nextPrompt);
        if (!anchor) continue;
        nextAnchors.push({ anchor, sourceIndex: j });
      }

      currentRun.nextAnchors = nextAnchors;
      currentRun.nextAnchor = nextAnchors[0]?.anchor ?? buildAnchorDescriptor(prompt);
      currentRun.nextAnchorSourceIndex = Number.isFinite(nextAnchors[0]?.sourceIndex) ? nextAnchors[0].sourceIndex : i;
      runs.push(currentRun);
      currentRun = null;
    }

    const anchor = buildAnchorDescriptor(prompt);
    lastAnchor = anchor;
    lastAnchorSourceIndex = i;

    if (anchor) {
      prevAnchorsWindow.push({ anchor, sourceIndex: i });
      while (prevAnchorsWindow.length > anchorWindowSize) {
        prevAnchorsWindow.shift();
      }
    }
  }

  if (currentRun) {
    runs.push(currentRun);
  }

  const uninserted = [];
  if (includeUninserted) {
    const prompts = Array.isArray(presetData?.prompts) ? presetData.prompts : [];
    for (const prompt of prompts) {
      if (!prompt || !prompt.identifier) continue;
      if (!isStitchEntry(prompt)) continue;
      if (insertedIdentifiers.has(prompt.identifier)) continue;
      const stitchId = getStitchId(prompt);
      if (!stitchId) continue;
      // Avoid duplication: if a stitch is inserted, don't also list it as uninserted.
      if (insertedStitchIds.has(stitchId)) continue;
      uninserted.push({
        stitchId,
        prompt: compressForSnapshot ? compressPromptForSnapshot(prompt) : cloneDeep(prompt),
      });
    }
  }

  return {
    schema: STITCH_PATCH_SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    runs,
    uninserted,
    reasoningBinding: readReasoningBinding(presetData),
  };
}

const BUILTIN_PROMPT_IDS = new Set([
  'main', 'nsfw', 'dialogueExamples', 'jailbreak', 'chatHistory', 'worldInfoAfter', 'worldInfoBefore',
  'enhanceDefinitions', 'charDescription', 'charPersonality', 'scenario', 'personaDescription',
]);

// 目标只剩酒馆出厂条目时说明没读到真预设，缝上去再存会把原条目整片冲掉
function assertTargetHasOwnEntries(targetData) {
  const own = targetData.prompts.filter(p => p?.identifier && !BUILTIN_PROMPT_IDS.has(p.identifier) && !isStitchEntry(p));
  if (own.length === 0) {
    throw new Error('目标预设里没读到原有条目（只有酒馆自带的基础条目），已停止缝合，没有改动任何内容');
  }
}

function applyStitchPatch(targetData, patch, options = {}) {
  const { preserveExistingNonPatchStitches = true, insertedEnabled } = options;

  if (!targetData || typeof targetData !== 'object') {
    throw new Error('Invalid target preset data.');
  }

  if (!patch || typeof patch !== 'object' || patch.schema !== STITCH_PATCH_SCHEMA_VERSION) {
    throw new Error('Invalid stitch patch.');
  }

  if (!Array.isArray(targetData.prompts)) targetData.prompts = [];
  assertTargetHasOwnEntries(targetData);
  const targetOrder = getOrCreateDummyCharacterPromptOrder(targetData);
  if (!Array.isArray(targetOrder.order)) targetOrder.order = [];

  const promptMap = buildPromptMapByIdentifier(targetData);
  const stitchById = new Map();
  const promptIndexByIdentifier = new Map();

  targetData.prompts.forEach((p, idx) => {
    if (p?.identifier) promptIndexByIdentifier.set(p.identifier, idx);
    const stitchId = getStitchId(p);
    if (stitchId) stitchById.set(stitchId, p);
  });

  const patchStitchIds = new Set();
  for (const run of Array.isArray(patch.runs) ? patch.runs : []) {
    for (const stitch of Array.isArray(run?.stitches) ? run.stitches : []) {
      if (stitch?.stitchId) patchStitchIds.add(stitch.stitchId);
    }
  }
  for (const stitch of Array.isArray(patch.uninserted) ? patch.uninserted : []) {
    if (stitch?.stitchId) patchStitchIds.add(stitch.stitchId);
  }

  // Detach patch stitches from order first so anchor indices are stable.
  const detachIdentifiers = new Set();
  for (const stitchId of patchStitchIds) {
    const existing = stitchById.get(stitchId);
    if (existing?.identifier) detachIdentifiers.add(existing.identifier);
  }
  targetOrder.order = targetOrder.order.filter(o => !detachIdentifiers.has(o?.identifier));

  const matcher = createAnchorMatcher(targetData);

  const groupStore = readGroupStore(targetData);
  const groupMembers = name => {
    const groupId = findGroupIdByName(groupStore, name);
    if (!groupId) return new Set();
    return new Set(
      [...promptMap.values()]
        .filter(p => !isStitchEntry(p) && String(groupStore.prompts?.[p.identifier]?.groupId ?? '') === groupId)
        .map(p => p.identifier),
    );
  };

  const stitchGroups = new Map();
  let addedPrompts = 0;
  let updatedPrompts = 0;
  let insertedOrder = 0;
  let movedOrder = 0;

  function upsertStitchPrompt(stitch) {
    const stitchId = stitch?.stitchId;
    const patchPrompt = stitch?.prompt;
    if (!stitchId || !patchPrompt || typeof patchPrompt !== 'object') return null;

    const existing = stitchById.get(stitchId);
    if (existing?.identifier) {
      const existingIdentifier = existing.identifier;
      const existingIndex = promptIndexByIdentifier.get(existingIdentifier);

      if (existingIndex != null) {
        const cleaned = sanitizePromptForSave(patchPrompt);
        cleaned.identifier = existingIdentifier;

        const existingMeta = readPresetTransferMeta(existing);
        const cleanedMeta = readPresetTransferMeta(cleaned);
        if (!cleanedMeta && existingMeta) {
          // Keep the existing stitch meta if patch prompt somehow lacks it.
          cleaned.pt_meta = existing.pt_meta;
        }

        targetData.prompts[existingIndex] = {
          ...existing,
          ...cleaned,
          identifier: existingIdentifier,
        };
      }

      // Refresh mapping reference
      const updatedPrompt = targetData.prompts[existingIndex] ?? existing;
      promptMap.set(existingIdentifier, updatedPrompt);
      stitchById.set(stitchId, updatedPrompt);
      updatedPrompts += 1;
      return existingIdentifier;
    }

    const cleaned = sanitizePromptForSave(patchPrompt);
    const desiredIdentifier = typeof cleaned.identifier === 'string' ? cleaned.identifier : null;
    const identifier = ensureUniqueIdentifier(targetData, desiredIdentifier);
    cleaned.identifier = identifier;

    targetData.prompts.push(cleaned);
    promptIndexByIdentifier.set(identifier, targetData.prompts.length - 1);
    promptMap.set(identifier, cleaned);
    stitchById.set(stitchId, cleaned);
    addedPrompts += 1;

    return identifier;
  }

  const runs = Array.isArray(patch.runs) ? patch.runs : [];
  for (const run of runs) {
    if (!run || !Array.isArray(run.stitches) || run.stitches.length === 0) continue;

    const resolveWithFallback = (primaryAnchor, primarySourceIndex, candidates) => {
      const primaryResolved = matcher.resolve(primaryAnchor);
      if (primaryResolved) {
        return {
          identifier: primaryResolved,
          sourceIndex: Number.isFinite(primarySourceIndex) ? primarySourceIndex : -1,
        };
      }

      const list = Array.isArray(candidates) ? candidates : [];
      for (const candidate of list) {
        const anchor = candidate?.anchor ?? candidate;
        const resolved = matcher.resolve(anchor);
        if (resolved) {
          return {
            identifier: resolved,
            sourceIndex: Number.isFinite(candidate?.sourceIndex) ? candidate.sourceIndex : -1,
          };
        }
      }

      return { identifier: null, sourceIndex: -1 };
    };

    const prevResolved = resolveWithFallback(run.prevAnchor, run.prevAnchorSourceIndex, run.prevAnchors);
    const nextResolved = resolveWithFallback(run.nextAnchor, run.nextAnchorSourceIndex, run.nextAnchors);

    const insertIndex = chooseInsertIndex(targetOrder.order, {
      prevAnchor: prevResolved.identifier,
      nextAnchor: nextResolved.identifier,
      prevAnchorSourceIndex: prevResolved.sourceIndex,
      nextAnchorSourceIndex: nextResolved.sourceIndex,
      startSourceIndex: Number.isFinite(run.startSourceIndex) ? run.startSourceIndex : -1,
      endSourceIndex: Number.isFinite(run.endSourceIndex) ? run.endSourceIndex : -1,
    });

    const afterPrev = insertIndex > 0 && targetOrder.order[insertIndex - 1]?.identifier === prevResolved.identifier;
    const skipPlaced = (index, samePlace) => {
      while (samePlace(stitchGroups.get(targetOrder.order[index]?.identifier))) index += 1;
      return index;
    };
    // 前一批缝合条目也贴着同一条时，排到它们后面，不插队
    let runIndex = afterPrev ? skipPlaced(insertIndex, Boolean) : insertIndex;

    for (const stitch of run.stitches) {
      const identifier = upsertStitchPrompt(stitch);
      if (!identifier) continue;

      const alreadyInOrder = targetOrder.order.some(o => o?.identifier === identifier);
      if (alreadyInOrder) {
        // It should have been detached earlier; just in case, treat it as move.
        targetOrder.order = targetOrder.order.filter(o => o?.identifier !== identifier);
        movedOrder += 1;
      }

      const groupName = typeof stitch?.groupName === 'string' ? stitch.groupName.trim() : '';
      const inGroup =
        groupName && Array.isArray(stitch.groupBefore) && Array.isArray(stitch.groupAfter)
          ? chooseIndexInGroup(targetOrder.order, groupMembers(groupName), promptMap, stitch)
          : null;
      let index = runIndex;
      if (inGroup) index = inGroup.after ? skipPlaced(inGroup.index, p => p?.name === groupName) : inGroup.index;
      if (index <= runIndex) runIndex += 1;

      targetOrder.order.splice(index, 0, {
        identifier,
        enabled: typeof insertedEnabled === 'boolean' ? insertedEnabled : stitch?.enabled === true,
      });
      stitchGroups.set(identifier, {
        name: groupName,
        ownGroup: stitch?.groupOnlyStitches === true,
      });
      insertedOrder += 1;
    }
  }

  // Uninserted stitches: ensure they exist but are not in the order.
  const uninserted = Array.isArray(patch.uninserted) ? patch.uninserted : [];
  for (const stitch of uninserted) {
    const identifier = upsertStitchPrompt({ ...stitch, enabled: null });
    if (!identifier) continue;
    const hadOrder = targetOrder.order.some(o => o?.identifier === identifier);
    if (hadOrder) {
      targetOrder.order = targetOrder.order.filter(o => o?.identifier !== identifier);
      movedOrder += 1;
    }
  }

  if (!preserveExistingNonPatchStitches) {
    // Optional: drop stitches not present in patch (disabled by default).
    const keepIdentifiers = new Set();
    for (const stitchId of patchStitchIds) {
      const p = stitchById.get(stitchId);
      if (p?.identifier) keepIdentifiers.add(p.identifier);
    }
    targetOrder.order = targetOrder.order.filter(o => {
      const prompt = promptMap.get(o?.identifier);
      if (!prompt) return true;
      if (!isStitchEntry(prompt)) return true;
      return keepIdentifiers.has(prompt.identifier);
    });
  }

  const groupedStitches = tagStitchesIntoGroups(targetData, stitchGroups);
  const reasoningCarried = carryReasoningBinding(patch.reasoningBinding, targetData);

  return {
    reasoningCarried,
    addedPrompts,
    updatedPrompts,
    insertedOrder,
    movedOrder,
    groupedStitches,
    appliedStitches: patchStitchIds.size,
  };
}

export { STITCH_PATCH_SCHEMA_VERSION, extractStitchPatch, applyStitchPatch, readGroupStore };
