const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { localize, plural } = require('../lib/i18n');
const source = fs.readFileSync(require.resolve('../renderer.js'), 'utf8');
const between = (start, end) => source.slice(source.indexOf(start), source.indexOf(end));
const actionForm = between('const actionNames =', 'let activeAlert =') + between('function validateAndApplyActionFormState(', 'function setupFirstRun(');
const todos = between('function renderTodos(', 'async function renderNotebookReminders(');

// Minimal DOM: class selectors only; a <select> without a selected option reads as its first option,
// and removing the focused element sends focus to <body> as in Chromium.
function createDom(ids = []) {
  const document = { body: null, activeElement: null };
  class Element {
    constructor(tagName) { Object.assign(this, { tagName, children: [], attributes: {}, dataset: {}, style: {}, className: '', ownValue: '', selected: false, disabled: false }); }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    append(...children) { children.forEach(child => this.appendChild(child)); }
    replaceChildren() { if (this !== document.activeElement && this.contains(document.activeElement)) document.activeElement = document.body; this.children = []; }
    set innerHTML(_) { this.replaceChildren(); }
    set textContent(value) { this.text = value; }
    get textContent() { return this.text; }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    getAttribute(name) { return this.attributes[name]; }
    contains(element) { for (; element; element = element.parentNode) if (element === this) return true; return false; }
    focus() { document.activeElement = this; }
    get value() { return this.tagName === 'select' ? (this.children.find(option => option.selected) || this.children[0])?.value ?? '' : this.ownValue; }
    set value(value) { if (this.tagName === 'select') this.children.forEach(option => { option.selected = option.value === value; }); else this.ownValue = value; }
    querySelectorAll(selector) {
      const name = selector.slice(1), found = [];
      const walk = element => element.children.forEach(child => { if (child.className.split(' ').includes(name)) found.push(child); walk(child); });
      walk(this); return found;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }
  document.body = document.activeElement = new Element('body');
  const byId = Object.fromEntries(ids.map(id => [id, document.body.appendChild(new Element(id === 'todo-text' ? 'input' : 'div'))]));
  Object.assign(document, { createElement: tag => new Element(tag), getElementById: id => byId[id] || null });
  return { document, byId, Element };
}

function loadActionForm() {
  const { document, byId, Element } = createDom(['add-action-to-sequence-btn']);
  const context = vm.createContext({
    URL, document, ipcRenderer: {}, localize, plural, isLinux: false,
    CortanaCustomActions: require('../lib/custom-actions'),
  });
  context.actionSequenceList = document.body.appendChild(new Element('div'));
  context.customActionTriggerInput = new Element('input');
  context.customActionTriggerInput.value = 'good morning';
  context.customActionSaveBtn = new Element('button');
  context.actionSequenceWarning = new Element('p');
  vm.runInContext(actionForm, context);
  const steps = () => context.actionSequenceList.children;
  return { context, document, byId, steps, run: code => vm.runInContext(code, context) };
}
function types(form) {
  return form.run('JSON.stringify(getCurrentActionsFromForm().map(action => action.type))');
}

test('Say something works at any step position and partial URLs are not wiped while reordering', () => {
  const form = loadActionForm();
  form.run("renderActionSequenceUI([{ type: 'speak', value: 'Good morning' }, { type: 'open_url', value: 'https://example.com/' }])");
  assert.equal(form.context.customActionSaveBtn.disabled, false);
  form.run('moveAction(0, 1)');
  assert.equal(types(form), JSON.stringify(['open_url', 'speak']));
  assert.equal(form.context.customActionSaveBtn.disabled, false);
  // Later steps also offer Say something.
  const later = form.steps()[1].querySelector('.action-item-type-select');
  assert.equal(later.children.some(option => option.value === 'speak'), true);

  // Typing a partial URL does not get erased when reordering steps, and shows a clear validation message.
  const urlInput = form.steps()[0].querySelector('.action-item-value-input');
  urlInput.value = 'example.com';
  form.run('moveAction(0, 1)');
  assert.equal(form.steps()[1].querySelector('.action-item-value-input').value, 'example.com');
  assert.equal(form.context.customActionSaveBtn.disabled, true);
  assert.match(form.context.actionSequenceWarning.textContent, /http:\/\//i);
});

test('rebuilding the custom action steps keeps keyboard focus on the matching control', () => {
  const form = loadActionForm();
  form.run("renderActionSequenceUI([{ type: 'open_app', value: 'notepad' }, { type: 'open_url', value: 'https://example.com/' }, { type: 'run_command', value: 'echo hi' }])");
  const select = form.steps()[1].querySelector('.action-item-type-select');
  select.focus();
  select.value = 'play_sound';
  select.onchange();
  const rebuilt = form.steps()[1].querySelector('.action-item-type-select');
  assert.notEqual(rebuilt, select);
  assert.equal(form.document.activeElement, rebuilt);
  assert.equal(rebuilt.value, 'play_sound');

  const button = label => form.steps().flatMap(step => step.querySelector('.action-item-controls').children).find(control => control.getAttribute('aria-label') === label);
  button('Move step 2 up').focus(); button('Move step 2 up').onclick();
  assert.equal(form.document.activeElement.getAttribute('aria-label'), 'Move step 1 down');
  button('Move step 2 down').focus(); button('Move step 2 down').onclick();
  assert.equal(form.document.activeElement.getAttribute('aria-label'), 'Move step 3 up');
  assert.equal(types(form), JSON.stringify(['play_sound', 'run_command', 'open_app']));

  button('Delete step 3').focus(); button('Delete step 3').onclick();
  assert.equal(form.document.activeElement.getAttribute('aria-label'), 'Delete step 2');
  button('Delete step 1').focus(); button('Delete step 1').onclick();
  assert.equal(form.document.activeElement.getAttribute('aria-label'), 'Delete step 1');
  button('Delete step 1').focus(); button('Delete step 1').onclick();
  assert.equal(form.document.activeElement, form.byId['add-action-to-sequence-btn']);

  // A rebuild that the user did not start from inside the list leaves focus alone.
  const trigger = form.context.customActionTriggerInput;
  trigger.focus();
  form.run("renderActionSequenceUI([{ type: 'open_app', value: 'notepad' }])");
  assert.equal(form.document.activeElement, trigger);
});

test('deleting a task keeps keyboard focus in the list', () => {
  const { document, byId } = createDom(['todo-list', 'todo-text', 'list-heading', 'delete-list', 'notebook-list-select']);
  const context = vm.createContext({ document, localize, CortanaLists: require('../lib/lists'), persistNotebook() {}, selectedListId: 'tasks' });
  context.notebookData = { notes: '', todos: ['Milk', 'Eggs', 'Bread'].map((text, index) => ({ id: String(index), text, done: false })) };
  vm.runInContext(todos + ';renderTodos()', context);
  const remove = text => byId['todo-list'].querySelectorAll('.notebook-delete').find(button => button.getAttribute('aria-label') === 'Delete ' + text);
  remove('Eggs').focus(); remove('Eggs').onclick();
  assert.equal(document.activeElement.getAttribute('aria-label'), 'Delete Bread');
  remove('Bread').focus(); remove('Bread').onclick();
  assert.equal(document.activeElement.getAttribute('aria-label'), 'Delete Milk');
  remove('Milk').focus(); remove('Milk').onclick();
  assert.equal(document.activeElement, byId['todo-text']);
  assert.equal(context.notebookData.todos.length, 0);
});
