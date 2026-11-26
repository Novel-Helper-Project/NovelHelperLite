<template>
  <div
    ref="rootEl"
    class="csv-editor"
    tabindex="0"
    @keydown="onRootKeydown"
    @paste="onRootPaste"
  >
    <!-- 顶部工具栏 -->
    <div class="csv-toolbar">
      <div class="csv-toolbar-group">
        <div class="csv-search-box">
          <span class="material-icons csv-search-icon">search</span>
          <input
            v-model="searchQuery"
            type="text"
            class="csv-search-input"
            placeholder="筛选单元格内容..."
          />
          <button
            v-if="searchQuery"
            type="button"
            class="csv-icon-btn"
            title="清除筛选"
            @click="searchQuery = ''"
          >
            <span class="material-icons">close</span>
          </button>
        </div>
        <span v-if="searchQuery" class="csv-match-badge">
          匹配 {{ visibleDataRows.length }} / {{ dataRowCount }} 行
        </span>
      </div>

      <div class="csv-toolbar-group">
        <label class="csv-toggle-label" title="将第一行固定为列表头">
          <input v-model="hasHeader" type="checkbox" @change="onHeaderModeToggle" />
          <span>首行表头</span>
        </label>

        <label class="csv-select-label" title="字段分隔符">
          <span>分隔符</span>
          <select :value="delimiter" class="csv-select" @change="onDelimiterChange">
            <option value=",">逗号 (,)</option>
            <option value="	">制表符 (Tab)</option>
            <option value=";">分号 (;)</option>
          </select>
        </label>
      </div>

      <div class="csv-toolbar-group">
        <button type="button" class="csv-btn" title="在选中行下方插入一行" @click="addRowBelow">
          <span class="material-icons">add</span>
          <span>插行</span>
        </button>
        <button type="button" class="csv-btn" title="复制当前选中行" :disabled="!canOperateDataRow" @click="duplicateSelectedRow">
          <span class="material-icons">content_copy</span>
          <span>复制行</span>
        </button>
        <button type="button" class="csv-btn" title="删除当前选中行" :disabled="!canOperateDataRow" @click="removeSelectedRow">
          <span class="material-icons">remove</span>
          <span>删行</span>
        </button>
        <span class="csv-divider" />
        <button type="button" class="csv-btn" title="在选中列右侧插入一列" @click="addColumnRight">
          <span class="material-icons">view_column</span>
          <span>插列</span>
        </button>
        <button
          type="button"
          class="csv-btn"
          title="删除当前选中列"
          :disabled="columnCount <= 1"
          @click="removeSelectedColumn"
        >
          <span class="material-icons">delete_sweep</span>
          <span>删列</span>
        </button>
        <span class="csv-divider" />
        <button type="button" class="csv-icon-btn" title="撤销 (Ctrl+Z)" :disabled="undoStack.length === 0" @click="undo">
          <span class="material-icons">undo</span>
        </button>
        <button type="button" class="csv-icon-btn" title="重做 (Ctrl+Y)" :disabled="redoStack.length === 0" @click="redo">
          <span class="material-icons">redo</span>
        </button>
      </div>

      <div class="csv-toolbar-meta">
        <span>{{ dataRowCount }} 行 × {{ columnCount }} 列</span>
      </div>
    </div>

    <!-- 虚拟滚动电子表格主视图 -->
    <div ref="scrollerEl" class="csv-scroller" @scroll="onScroll">
      <table class="csv-table" :style="{ width: totalTableWidth + 'px' }">
        <colgroup>
          <col :style="{ width: ROW_NUM_WIDTH + 'px' }" />
          <col
            v-for="colIdx in columnIndices"
            :key="colIdx"
            :style="{ width: getColumnWidth(colIdx) + 'px' }"
          />
        </colgroup>

        <thead>
          <tr>
            <th class="csv-corner-cell" title="行号">#</th>
            <th
              v-for="colIdx in columnIndices"
              :key="colIdx"
              class="csv-header-cell"
              :class="{ 'is-selected-col': selectedCell?.col === colIdx }"
              @click="onHeaderClick(colIdx)"
              @dblclick="hasHeader && startEditing(0, colIdx)"
            >
              <template v-if="hasHeader && isEditing(0, colIdx)">
                <input
                  ref="activeInputEl"
                  v-model="editingValue"
                  type="text"
                  class="csv-cell-input csv-header-input"
                  @keydown.stop="onInputKeydown"
                  @blur="commitEdit"
                />
              </template>
              <div v-else class="csv-header-content">
                <span class="csv-col-letter">{{ columnIndexToLabel(colIdx) }}</span>
                <span v-if="hasHeader" class="csv-header-title" :title="headerRow[colIdx] || ''">
                  {{ headerRow[colIdx] || '(空表头)' }}
                </span>
                <button
                  type="button"
                  class="csv-sort-btn"
                  :class="{ 'is-active': sortState?.col === colIdx }"
                  title="按此列排序"
                  @click.stop="toggleSort(colIdx)"
                >
                  <span class="material-icons">
                    {{
                      sortState?.col === colIdx
                        ? sortState.dir === 'asc'
                          ? 'arrow_upward'
                          : 'arrow_downward'
                        : 'unfold_more'
                    }}
                  </span>
                </button>
              </div>
              <div
                class="csv-col-resizer"
                title="拖拽调整列宽"
                @mousedown.stop.prevent="startColumnResize(colIdx, $event)"
              />
            </th>
          </tr>
        </thead>

        <tbody>
          <tr v-if="topSpacerHeight > 0" class="csv-spacer-row">
            <td :colspan="columnCount + 1" :style="{ height: topSpacerHeight + 'px' }" />
          </tr>

          <tr
            v-for="item in virtualRows"
            :key="item.rowIndex"
            class="csv-data-row"
            :class="{ 'is-selected-row': selectedCell?.row === item.rowIndex }"
          >
            <td
              class="csv-row-num"
              @click="selectCell(item.rowIndex, selectedCell?.col ?? 0)"
            >
              {{ hasHeader ? item.rowIndex : item.rowIndex + 1 }}
            </td>
            <td
              v-for="colIdx in columnIndices"
              :key="colIdx"
              class="csv-cell"
              :class="{
                'is-selected': selectedCell?.row === item.rowIndex && selectedCell?.col === colIdx,
                'is-editing': isEditing(item.rowIndex, colIdx),
                'is-match': isSearchMatch(item.cells[colIdx] ?? ''),
              }"
              @click="selectCell(item.rowIndex, colIdx)"
              @dblclick="startEditing(item.rowIndex, colIdx)"
            >
              <template v-if="isEditing(item.rowIndex, colIdx)">
                <textarea
                  v-if="editingMultiline"
                  ref="activeTextareaEl"
                  v-model="editingValue"
                  class="csv-cell-textarea"
                  rows="3"
                  @keydown.stop="onInputKeydown"
                  @blur="commitEdit"
                />
                <input
                  v-else
                  ref="activeInputEl"
                  v-model="editingValue"
                  type="text"
                  class="csv-cell-input"
                  @keydown.stop="onInputKeydown"
                  @blur="commitEdit"
                />
              </template>
              <div v-else class="csv-cell-display" :title="item.cells[colIdx] ?? ''">
                <span
                  v-if="extractHexColor(item.cells[colIdx] ?? '')"
                  class="csv-color-dot"
                  :style="{ backgroundColor: extractHexColor(item.cells[colIdx] ?? '')! }"
                />
                <span class="csv-cell-text">{{ item.cells[colIdx] ?? '' }}</span>
              </div>
            </td>
          </tr>

          <tr v-if="bottomSpacerHeight > 0" class="csv-spacer-row">
            <td :colspan="columnCount + 1" :style="{ height: bottomSpacerHeight + 'px' }" />
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { OpenFile } from 'src/stores/workspace';
import { saveFile } from 'src/services/fileSaver';
import { callExtHost } from 'src/host/mainThreadHost';
import {
  cloneGridRows,
  columnIndexToLabel,
  deleteGridColumn,
  deleteGridRow,
  duplicateGridRow,
  insertGridColumn,
  insertGridRow,
  parseCsvDocument,
  pasteGridBlock,
  serializeCsvDocument,
  setGridCell,
  sortGridRows,
  type CsvDelimiter,
} from 'src/services/csvDocument';

const ROW_HEIGHT = 32;
const ROW_NUM_WIDTH = 48;
const DEFAULT_COL_WIDTH = 160;
const MIN_COL_WIDTH = 72;
const MAX_COL_WIDTH = 640;
const VIRTUAL_OVERSCAN = 12;
const MAX_UNDO_HISTORY = 100;
const WORKER_CSV_THRESHOLD_CHARS = 32_768;

const props = defineProps<{
  file: OpenFile;
}>();

const emit = defineEmits<{
  'update:content': [content: string];
}>();

const rootEl = ref<HTMLDivElement | null>(null);
const scrollerEl = ref<HTMLDivElement | null>(null);
const activeInputEl = ref<HTMLInputElement | HTMLInputElement[] | null>(null);
const activeTextareaEl = ref<HTMLTextAreaElement | HTMLTextAreaElement[] | null>(null);

const rows = ref<string[][]>([['']]);
const delimiter = ref<CsvDelimiter>(',');
const hasBom = ref(false);
const eol = ref<'\r\n' | '\n'>('\n');
const hasHeader = ref(true);

const searchQuery = ref('');
const selectedCell = ref<{ row: number; col: number } | null>(null);
const editingCell = ref<{ row: number; col: number } | null>(null);
const editingValue = ref('');
const sortState = ref<{ col: number; dir: 'asc' | 'desc' } | null>(null);

const columnWidths = reactive<Record<number, number>>({});
const scrollTop = ref(0);
const viewportHeight = ref(600);

const undoStack = ref<string[][][]>([]);
const redoStack = ref<string[][][]>([]);

let lastEmittedContent: string | null = null;
let resizeObserver: ResizeObserver | null = null;

const columnCount = computed(() => Math.max(1, rows.value[0]?.length ?? 1));
const columnIndices = computed(() => Array.from({ length: columnCount.value }, (_, i) => i));
const headerRow = computed(() => rows.value[0] ?? []);
const dataStartIndex = computed(() => (hasHeader.value ? 1 : 0));
const dataRowCount = computed(() => Math.max(0, rows.value.length - dataStartIndex.value));

const editingMultiline = computed(() => editingValue.value.includes('\n'));

const canOperateDataRow = computed(() => {
  if (!selectedCell.value) return false;
  return selectedCell.value.row >= dataStartIndex.value && selectedCell.value.row < rows.value.length;
});

function getColumnWidth(colIdx: number): number {
  return columnWidths[colIdx] ?? DEFAULT_COL_WIDTH;
}

const totalTableWidth = computed(() => {
  let width = ROW_NUM_WIDTH;
  for (let i = 0; i < columnCount.value; i++) {
    width += getColumnWidth(i);
  }
  return width;
});

const visibleDataRows = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();
  const start = dataStartIndex.value;
  const result: Array<{ rowIndex: number; cells: string[] }> = [];
  for (let i = start; i < rows.value.length; i++) {
    const cells = rows.value[i]!;
    if (!query || cells.some((cell) => cell.toLowerCase().includes(query))) {
      result.push({ rowIndex: i, cells });
    }
  }
  return result;
});

const virtualWindow = computed(() => {
  const total = visibleDataRows.value.length;
  const start = Math.max(0, Math.floor(scrollTop.value / ROW_HEIGHT) - VIRTUAL_OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight.value / ROW_HEIGHT) + VIRTUAL_OVERSCAN * 2;
  const end = Math.min(total, start + visibleCount);
  return { start, end, total };
});

const virtualRows = computed(() =>
  visibleDataRows.value.slice(virtualWindow.value.start, virtualWindow.value.end),
);
const topSpacerHeight = computed(() => virtualWindow.value.start * ROW_HEIGHT);
const bottomSpacerHeight = computed(
  () => Math.max(0, virtualWindow.value.total - virtualWindow.value.end) * ROW_HEIGHT,
);

function isEditing(row: number, col: number): boolean {
  return editingCell.value?.row === row && editingCell.value?.col === col;
}

function isSearchMatch(value: string): boolean {
  const query = searchQuery.value.trim().toLowerCase();
  if (!query) return false;
  return value.toLowerCase().includes(query);
}

function extractHexColor(value: string): string | null {
  const trimmed = value.trim();
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed) ? trimmed : null;
}

function autoFitColumnWidths(grid: string[][]): void {
  const cols = grid[0]?.length ?? 0;
  const sampleRows = grid.slice(0, 60);
  for (let c = 0; c < cols; c++) {
    if (columnWidths[c] !== undefined) continue;
    let maxChars = 6;
    for (const row of sampleRows) {
      const text = (row[c] ?? '').split('\n')[0] ?? '';
      // Rough width weighting: CJK characters take ~2 latin chars
      const weighted = Array.from(text).reduce(
        (sum, ch) => sum + (ch.charCodeAt(0) > 0x7f ? 2 : 1),
        0,
      );
      if (weighted > maxChars) maxChars = weighted;
    }
    columnWidths[c] = Math.max(100, Math.min(280, Math.round(maxChars * 8.5 + 42)));
  }
}

let loadGeneration = 0;

function applyParsedDocument(parsed: ReturnType<typeof parseCsvDocument>): void {
  rows.value = parsed.rows;
  delimiter.value = parsed.delimiter;
  hasBom.value = parsed.hasBom;
  eol.value = parsed.eol;
  hasHeader.value = parsed.hasHeader;
  sortState.value = null;
  undoStack.value = [];
  redoStack.value = [];
  editingCell.value = null;
  autoFitColumnWidths(parsed.rows);
  if (parsed.rows.length > 0) {
    const initialRow = parsed.hasHeader && parsed.rows.length > 1 ? 1 : 0;
    selectedCell.value = { row: initialRow, col: 0 };
  }
}

function loadFromFileContent(content: string, preserveDelimiter = false): void {
  const gen = ++loadGeneration;
  if (content.length >= WORKER_CSV_THRESHOLD_CHARS) {
    void callExtHost('csv.parse', {
      content,
      fileName: props.file.name,
      ...(preserveDelimiter ? { delimiter: delimiter.value } : {}),
    })
      .then((parsed) => {
        if (gen !== loadGeneration) return;
        applyParsedDocument(parsed);
      })
      .catch(() => {
        if (gen !== loadGeneration) return;
        applyParsedDocument(
          parseCsvDocument(content, {
            fileName: props.file.name,
            ...(preserveDelimiter ? { delimiter: delimiter.value } : {}),
          }),
        );
      });
    return;
  }
  const parsed = parseCsvDocument(content, {
    fileName: props.file.name,
    ...(preserveDelimiter ? { delimiter: delimiter.value } : {}),
  });
  applyParsedDocument(parsed);
}

let serializeGeneration = 0;

function emitSerialized(): void {
  const payload = {
    rows: rows.value,
    delimiter: delimiter.value,
    hasBom: hasBom.value,
    eol: eol.value,
  };
  if (rows.value.length > 500) {
    const gen = ++serializeGeneration;
    void callExtHost('csv.serialize', payload)
      .then((serialized) => {
        if (gen !== serializeGeneration) return;
        lastEmittedContent = serialized;
        emit('update:content', serialized);
      })
      .catch(() => {
        if (gen !== serializeGeneration) return;
        const serialized = serializeCsvDocument(payload);
        lastEmittedContent = serialized;
        emit('update:content', serialized);
      });
    return;
  }
  const serialized = serializeCsvDocument(payload);
  lastEmittedContent = serialized;
  emit('update:content', serialized);
}

function applyGridMutation(nextRows: string[][], recordHistory = true): void {
  if (recordHistory) {
    undoStack.value.push(cloneGridRows(rows.value));
    if (undoStack.value.length > MAX_UNDO_HISTORY) {
      undoStack.value.shift();
    }
    redoStack.value = [];
  }
  rows.value = nextRows;
  emitSerialized();
}

function selectCell(row: number, col: number): void {
  if (editingCell.value && (editingCell.value.row !== row || editingCell.value.col !== col)) {
    commitEdit();
  }
  const clampedRow = Math.max(0, Math.min(row, rows.value.length - 1));
  const clampedCol = Math.max(0, Math.min(col, columnCount.value - 1));
  selectedCell.value = { row: clampedRow, col: clampedCol };
}

function onHeaderClick(colIdx: number): void {
  const targetRow = hasHeader.value ? 0 : (selectedCell.value?.row ?? 0);
  selectCell(targetRow, colIdx);
}

function focusEditorInput(): void {
  void nextTick(() => {
    const raw = editingMultiline.value ? activeTextareaEl.value : activeInputEl.value;
    const el = Array.isArray(raw) ? raw[0] : raw;
    if (el) {
      el.focus();
      el.select();
    }
  });
}

function startEditing(row: number, col: number, initialValue?: string): void {
  if (row < 0 || row >= rows.value.length || col < 0 || col >= columnCount.value) return;
  selectedCell.value = { row, col };
  editingCell.value = { row, col };
  editingValue.value = initialValue !== undefined ? initialValue : (rows.value[row]?.[col] ?? '');
  focusEditorInput();
}

function commitEdit(): void {
  if (!editingCell.value) return;
  const { row, col } = editingCell.value;
  const prev = rows.value[row]?.[col] ?? '';
  const next = editingValue.value;
  editingCell.value = null;
  if (prev !== next) {
    applyGridMutation(setGridCell(rows.value, row, col, next));
  }
}

function cancelEdit(): void {
  editingCell.value = null;
  rootEl.value?.focus();
}

function moveSelection(deltaRow: number, deltaCol: number): void {
  const cur = selectedCell.value ?? { row: dataStartIndex.value, col: 0 };
  const nextRow = Math.max(dataStartIndex.value, Math.min(rows.value.length - 1, cur.row + deltaRow));
  const nextCol = Math.max(0, Math.min(columnCount.value - 1, cur.col + deltaCol));
  selectedCell.value = { row: nextRow, col: nextCol };
  ensureRowVisible(nextRow);
}

function ensureRowVisible(rowIndex: number): void {
  const scroller = scrollerEl.value;
  if (!scroller) return;
  const visibleIdx = visibleDataRows.value.findIndex((item) => item.rowIndex === rowIndex);
  if (visibleIdx < 0) return;
  const rowTop = visibleIdx * ROW_HEIGHT;
  const rowBottom = rowTop + ROW_HEIGHT;
  const headerOffset = 34;
  if (rowTop < scroller.scrollTop) {
    scroller.scrollTop = rowTop;
  } else if (rowBottom > scroller.scrollTop + scroller.clientHeight - headerOffset) {
    scroller.scrollTop = rowBottom - (scroller.clientHeight - headerOffset);
  }
}

function onInputKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    commitEdit();
    void saveCurrentFile();
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    cancelEdit();
    return;
  }
  if (event.key === 'Tab') {
    event.preventDefault();
    const target = editingCell.value;
    commitEdit();
    if (target) {
      moveSelection(0, event.shiftKey ? -1 : 1);
    }
    rootEl.value?.focus();
    return;
  }
  if (event.key === 'Enter' && !event.altKey) {
    if (editingMultiline.value && event.shiftKey) return;
    event.preventDefault();
    const target = editingCell.value;
    commitEdit();
    if (target) {
      moveSelection(event.shiftKey ? -1 : 1, 0);
    }
    rootEl.value?.focus();
  }
}

function onRootKeydown(event: KeyboardEvent): void {
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
    return;
  }

  const ctrl = event.ctrlKey || event.metaKey;
  if (ctrl && event.key.toLowerCase() === 's') {
    event.preventDefault();
    void saveCurrentFile();
    return;
  }
  if (ctrl && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
    return;
  }
  if (ctrl && event.key.toLowerCase() === 'y') {
    event.preventDefault();
    redo();
    return;
  }

  if (!selectedCell.value) return;
  const { row, col } = selectedCell.value;

  if (event.key === 'ArrowUp') {
    event.preventDefault();
    moveSelection(-1, 0);
  } else if (event.key === 'ArrowDown') {
    event.preventDefault();
    moveSelection(1, 0);
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    moveSelection(0, -1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    moveSelection(0, 1);
  } else if (event.key === 'Tab') {
    event.preventDefault();
    moveSelection(0, event.shiftKey ? -1 : 1);
  } else if (event.key === 'Enter' || event.key === 'F2') {
    event.preventDefault();
    startEditing(row, col);
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault();
    const prev = rows.value[row]?.[col] ?? '';
    if (prev !== '') {
      applyGridMutation(setGridCell(rows.value, row, col, ''));
    }
  } else if (!ctrl && !event.altKey && event.key.length === 1) {
    event.preventDefault();
    startEditing(row, col, event.key);
  }
}

function onRootPaste(event: ClipboardEvent): void {
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
  if (!selectedCell.value) return;
  const text = event.clipboardData?.getData('text/plain');
  if (!text) return;
  event.preventDefault();
  applyGridMutation(pasteGridBlock(rows.value, selectedCell.value.row, selectedCell.value.col, text));
}

function addRowBelow(): void {
  commitEdit();
  const insertAt = selectedCell.value
    ? Math.max(dataStartIndex.value, selectedCell.value.row + 1)
    : rows.value.length;
  applyGridMutation(insertGridRow(rows.value, insertAt));
  selectedCell.value = { row: insertAt, col: selectedCell.value?.col ?? 0 };
  ensureRowVisible(insertAt);
}

function duplicateSelectedRow(): void {
  if (!canOperateDataRow.value || !selectedCell.value) return;
  commitEdit();
  const targetRow = selectedCell.value.row;
  applyGridMutation(duplicateGridRow(rows.value, targetRow));
  selectedCell.value = { row: targetRow + 1, col: selectedCell.value.col };
  ensureRowVisible(targetRow + 1);
}

function removeSelectedRow(): void {
  if (!canOperateDataRow.value || !selectedCell.value) return;
  commitEdit();
  const targetRow = selectedCell.value.row;
  applyGridMutation(deleteGridRow(rows.value, targetRow));
  selectedCell.value = {
    row: Math.max(dataStartIndex.value, Math.min(targetRow, rows.value.length - 1)),
    col: selectedCell.value.col,
  };
}

function addColumnRight(): void {
  commitEdit();
  const insertAt = selectedCell.value ? selectedCell.value.col + 1 : columnCount.value;
  applyGridMutation(
    insertGridColumn(rows.value, insertAt, {
      hasHeader: hasHeader.value,
      headerName: `列${insertAt + 1}`,
    }),
  );
  selectedCell.value = { row: selectedCell.value?.row ?? dataStartIndex.value, col: insertAt };
}

function removeSelectedColumn(): void {
  if (columnCount.value <= 1) return;
  commitEdit();
  const targetCol = selectedCell.value?.col ?? columnCount.value - 1;
  applyGridMutation(deleteGridColumn(rows.value, targetCol));
  selectedCell.value = {
    row: selectedCell.value?.row ?? dataStartIndex.value,
    col: Math.max(0, Math.min(targetCol, columnCount.value - 1)),
  };
}

function toggleSort(colIdx: number): void {
  commitEdit();
  const nextDir: 'asc' | 'desc' =
    sortState.value?.col === colIdx && sortState.value.dir === 'asc' ? 'desc' : 'asc';
  sortState.value = { col: colIdx, dir: nextDir };
  applyGridMutation(sortGridRows(rows.value, colIdx, nextDir, hasHeader.value));
}

function onDelimiterChange(event: Event): void {
  commitEdit();
  const next = (event.target as HTMLSelectElement).value as CsvDelimiter;
  if (next === delimiter.value) return;
  delimiter.value = next;
  emitSerialized();
}

function onHeaderModeToggle(): void {
  commitEdit();
  if (selectedCell.value && hasHeader.value && selectedCell.value.row === 0 && rows.value.length > 1) {
    selectedCell.value = { row: 1, col: selectedCell.value.col };
  }
}

function undo(): void {
  commitEdit();
  const previous = undoStack.value.pop();
  if (!previous) return;
  redoStack.value.push(cloneGridRows(rows.value));
  rows.value = previous;
  emitSerialized();
}

function redo(): void {
  commitEdit();
  const next = redoStack.value.pop();
  if (!next) return;
  undoStack.value.push(cloneGridRows(rows.value));
  rows.value = next;
  emitSerialized();
}

async function saveCurrentFile(): Promise<void> {
  const serialized = serializeCsvDocument({
    rows: rows.value,
    delimiter: delimiter.value,
    hasBom: hasBom.value,
    eol: eol.value,
  });
  lastEmittedContent = serialized;
  emit('update:content', serialized);
  await saveFile(props.file, serialized);
}

function onScroll(): void {
  scrollTop.value = scrollerEl.value?.scrollTop ?? 0;
}

// 列宽拖拽
let resizingCol: number | null = null;
let resizeStartX = 0;
let resizeStartWidth = DEFAULT_COL_WIDTH;

function startColumnResize(colIdx: number, event: MouseEvent): void {
  resizingCol = colIdx;
  resizeStartX = event.clientX;
  resizeStartWidth = getColumnWidth(colIdx);
  window.addEventListener('mousemove', onColumnResizeMove);
  window.addEventListener('mouseup', onColumnResizeEnd);
}

function onColumnResizeMove(event: MouseEvent): void {
  if (resizingCol === null) return;
  const nextWidth = Math.max(
    MIN_COL_WIDTH,
    Math.min(MAX_COL_WIDTH, resizeStartWidth + (event.clientX - resizeStartX)),
  );
  columnWidths[resizingCol] = nextWidth;
}

function onColumnResizeEnd(): void {
  resizingCol = null;
  window.removeEventListener('mousemove', onColumnResizeMove);
  window.removeEventListener('mouseup', onColumnResizeEnd);
}

watch(
  () => props.file.content,
  (content) => {
    if (content === lastEmittedContent) return;
    loadFromFileContent(content);
  },
  { immediate: true },
);

watch(
  () => props.file.path,
  () => {
    lastEmittedContent = null;
    for (const key of Object.keys(columnWidths)) {
      delete columnWidths[Number(key)];
    }
    loadFromFileContent(props.file.content);
  },
);

onMounted(() => {
  if (scrollerEl.value) {
    viewportHeight.value = scrollerEl.value.clientHeight || 600;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        viewportHeight.value = scrollerEl.value?.clientHeight || 600;
      });
      resizeObserver.observe(scrollerEl.value);
    }
  }
});

onBeforeUnmount(() => {
  commitEdit();
  onColumnResizeEnd();
  resizeObserver?.disconnect();
  resizeObserver = null;
});
</script>

<style scoped>
.csv-editor {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--vscode-editor-background);
  color: var(--vscode-foreground, var(--vscode-text));
  outline: none;
  font-size: 13px;
}

.csv-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--vscode-border);
  background: var(--vscode-sideBar-background, var(--vscode-sidebar-bg));
  flex-shrink: 0;
}

.csv-toolbar-group {
  display: flex;
  align-items: center;
  gap: 6px;
}

.csv-search-box {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border: 1px solid var(--vscode-input-border, var(--vscode-border));
  border-radius: 3px;
  background: var(--vscode-input-background, var(--vscode-editor-background));
}

.csv-search-icon {
  font-size: 15px;
  color: var(--vscode-muted, var(--vscode-descriptionForeground));
}

.csv-search-input {
  border: none;
  outline: none;
  background: transparent;
  color: var(--vscode-input-foreground, var(--vscode-foreground, var(--vscode-text)));
  width: 160px;
  font-size: 12px;
}

.csv-match-badge {
  font-size: 11px;
  color: var(--vscode-muted, var(--vscode-descriptionForeground));
}

.csv-toggle-label,
.csv-select-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--vscode-muted, var(--vscode-descriptionForeground));
  cursor: pointer;
  user-select: none;
}

.csv-select {
  border: 1px solid var(--vscode-input-border, var(--vscode-border));
  border-radius: 3px;
  background: var(--vscode-input-background, var(--vscode-editor-background));
  color: var(--vscode-input-foreground, var(--vscode-foreground, var(--vscode-text)));
  font-size: 12px;
  padding: 2px 4px;
}

.csv-btn,
.csv-icon-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: 1px solid transparent;
  border-radius: 3px;
  background: transparent;
  color: var(--vscode-foreground, var(--vscode-text));
  font-size: 12px;
  padding: 3px 6px;
  cursor: pointer;
}

.csv-icon-btn {
  padding: 3px;
}

.csv-btn:hover:not(:disabled),
.csv-icon-btn:hover:not(:disabled) {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.08));
}

.csv-btn:disabled,
.csv-icon-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.csv-btn .material-icons,
.csv-icon-btn .material-icons {
  font-size: 15px;
}

.csv-divider {
  width: 1px;
  height: 16px;
  background: var(--vscode-border);
}

.csv-toolbar-meta {
  margin-left: auto;
  font-size: 11px;
  color: var(--vscode-muted, var(--vscode-descriptionForeground));
  white-space: nowrap;
}

.csv-scroller {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  position: relative;
}

.csv-table {
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
}

.csv-corner-cell,
.csv-header-cell {
  position: sticky;
  top: 0;
  z-index: 3;
  height: 34px;
  background: var(--vscode-sideBar-background, var(--vscode-sidebar-bg));
  border-right: 1px solid var(--vscode-border);
  border-bottom: 1px solid var(--vscode-border);
  font-weight: 500;
  text-align: left;
  user-select: none;
  padding: 0;
}

.csv-corner-cell {
  left: 0;
  z-index: 4;
  text-align: center;
  color: var(--vscode-muted, var(--vscode-descriptionForeground));
  font-size: 11px;
}

.csv-header-cell.is-selected-col {
  background: var(--vscode-list-hoverBackground, rgba(128, 128, 128, 0.14));
}

.csv-header-content {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 8px;
  height: 100%;
  min-width: 0;
}

.csv-col-letter {
  font-size: 10px;
  opacity: 0.65;
  flex-shrink: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.csv-header-title {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

.csv-sort-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--vscode-muted, var(--vscode-descriptionForeground));
  padding: 2px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  opacity: 0.5;
}

.csv-header-cell:hover .csv-sort-btn,
.csv-sort-btn.is-active {
  opacity: 1;
  color: var(--vscode-focusBorder, #0078d4);
}

.csv-sort-btn .material-icons {
  font-size: 14px;
}

.csv-col-resizer {
  position: absolute;
  top: 0;
  right: 0;
  width: 5px;
  height: 100%;
  cursor: col-resize;
}

.csv-col-resizer:hover {
  background: var(--vscode-focusBorder, #0078d4);
}

.csv-data-row {
  height: 32px;
}

.csv-data-row:hover .csv-cell:not(.is-selected) {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.03));
}

.csv-row-num {
  position: sticky;
  left: 0;
  z-index: 2;
  background: var(--vscode-sideBar-background, var(--vscode-sidebar-bg));
  border-right: 1px solid var(--vscode-border);
  border-bottom: 1px solid var(--vscode-border);
  text-align: center;
  font-size: 11px;
  color: var(--vscode-muted, var(--vscode-descriptionForeground));
  user-select: none;
  cursor: pointer;
}

.csv-data-row.is-selected-row .csv-row-num {
  color: var(--vscode-foreground, var(--vscode-text));
  font-weight: 600;
}

.csv-cell {
  border-right: 1px solid var(--vscode-border);
  border-bottom: 1px solid var(--vscode-border);
  padding: 0;
  vertical-align: middle;
  position: relative;
  cursor: cell;
  height: 32px;
}

.csv-cell.is-selected {
  box-shadow: inset 0 0 0 2px var(--vscode-focusBorder, #0078d4);
}

.csv-cell.is-match {
  background: rgba(255, 200, 0, 0.14);
}

.csv-cell-display {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px;
  height: 31px;
  overflow: hidden;
}

.csv-cell-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1 1 auto;
}

.csv-color-dot {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  border: 1px solid rgba(128, 128, 128, 0.5);
  flex-shrink: 0;
}

.csv-cell-input,
.csv-cell-textarea {
  width: 100%;
  border: none;
  outline: none;
  background: var(--vscode-input-background, var(--vscode-editor-background));
  color: var(--vscode-input-foreground, var(--vscode-foreground, var(--vscode-text)));
  font: inherit;
  padding: 4px 8px;
  box-sizing: border-box;
}

.csv-cell-input {
  height: 30px;
}

.csv-header-input {
  height: 32px;
  font-weight: 500;
}

.csv-cell-textarea {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 5;
  min-height: 76px;
  resize: vertical;
  border: 2px solid var(--vscode-focusBorder, #0078d4);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
}

.csv-spacer-row td {
  padding: 0;
  border: none;
}
</style>
