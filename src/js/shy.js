// Soft hyphens (U+00AD) in titles, plain text and CKEditor fields:
// Ctrl+Shift+- inserts one at the cursor and existing ones get a visible
// marker while editing. The stored value is always the plain character.

const SHY = '­';
const MARKER = 'mle-shy';

const PLAIN_INPUTS = [
	'.field[data-type$="PlainText"] input.text',
	'.field[data-type$="PlainText"] textarea',
	'.field[data-attribute="title"] input.text',
].join(',');

export function initSoftHyphens() {
	fixSlugGenerator();

	document.addEventListener('keydown', onPlainKeydown, true);

	scan(document.body);
	new MutationObserver(records => {
		for (const r of records) {
			for (const node of r.addedNodes) {
				if (node.nodeType === Node.ELEMENT_NODE) scan(node);
			}
		}
	}).observe(document.body, { childList: true, subtree: true });
}

function isShyShortcut(ev) {
	// the minus key gives `_` with shift on most layouts
	return (
		ev.ctrlKey &&
		ev.shiftKey &&
		!ev.altKey &&
		(ev.key === '-' || ev.key === '_' || ev.code === 'Minus')
	);
}

function scan(root) {
	const editables = root.querySelectorAll('.ck-editor__editable');
	editables.forEach(el => initEditable(el));
	if (root.matches?.('.ck-editor__editable')) initEditable(root);

	root.querySelectorAll(PLAIN_INPUTS).forEach(initPlain);
	if (root.matches?.(PLAIN_INPUTS)) initPlain(root);
}

// slugs are generated from the title, the soft hyphen must not split words
function fixSlugGenerator() {
	const proto = window.Craft?.SlugGenerator?.prototype;
	if (!proto) return;

	const orig = proto.generateTargetValue;
	proto.generateTargetValue = function (value) {
		return orig.call(this, value.replaceAll(SHY, ''));
	};
}

// CKEditor

function initEditable(el, tries = 0) {
	if (el._mleShy) return;

	// the editor sets the instance on the element after it is in the dom
	const editor = el.ckeditorInstance;
	if (!editor) {
		if (tries < 50) setTimeout(() => initEditable(el, tries + 1), 100);
		return;
	}

	el._mleShy = true;
	if (editor._mleShy) return;
	editor._mleShy = true;

	initEditor(editor);
}

function initEditor(editor) {
	const model = editor.model;

	editor.conversion.for('editingDowncast').markerToHighlight({
		model: MARKER,
		view: { classes: MARKER },
	});

	const insert = () => {
		model.change(writer => {
			const attrs = model.document.selection.getAttributes();
			model.insertContent(writer.createText(SHY, attrs));
		});
		editor.editing.view.focus();
	};

	editor.editing.view.document.on(
		'keydown',
		(evt, data) => {
			if (!isShyShortcut(data.domEvent)) return;
			data.preventDefault();
			evt.stop();
			insert();
		},
		{ priority: 'high' },
	);

	addToolbarButton(editor, insert);

	model.document.on('change:data', () => syncMarkers(editor));
	syncMarkers(editor);
}

// a marker around every soft hyphen, shown as a highlight in the editing
// view only, so nothing of it ends up in the data
function syncMarkers(editor) {
	const model = editor.model;

	const ranges = [];
	for (const root of model.document.getRoots()) {
		const range = model.createRangeIn(root);
		for (const item of range.getItems()) {
			if (!item.is('$textProxy')) continue;

			let idx = item.data.indexOf(SHY);
			while (idx !== -1) {
				const start = model.createPositionAt(
					item.parent,
					item.startOffset + idx,
				);
				ranges.push(model.createRange(start, start.getShiftedBy(1)));
				idx = item.data.indexOf(SHY, idx + 1);
			}
		}
	}

	const existing = [...model.markers.getMarkersGroup(MARKER)];
	if (!ranges.length && !existing.length) return;

	model.change(writer => {
		existing.forEach(m => writer.removeMarker(m));
		ranges.forEach((range, i) => {
			writer.addMarker(`${MARKER}:${i}`, {
				range,
				usingOperation: false,
				affectsData: false,
			});
		});
	});
}

// the toolbar is built before we get the editor, so we create the button
// with the class of an existing plain button
function addToolbarButton(editor, insert) {
	try {
		const toolbar = editor.ui.view.toolbar;
		if (!toolbar) return;

		const Button = findButtonClass(toolbar.items);
		if (!Button) return;

		const button = new Button(editor.locale);
		button.set({
			label: '-',
			withText: true,
			tooltip: 'Soft hyphen (Ctrl+Shift+-)',
			class: 'mle-shy-button',
		});
		button.on('execute', insert);
		toolbar.items.add(button);
	} catch (e) {
		console.warn('meierlabs-extensions: no soft hyphen button', e);
	}
}

function findButtonClass(items) {
	for (const item of items) {
		// plain buttons have isToggleable and no panel or arrow
		if (
			item.isToggleable !== undefined &&
			item.withKeystroke !== undefined &&
			!item.arrowView &&
			!item.actionView
		) {
			return item.constructor;
		}
	}
	return null;
}

// plain text inputs

function onPlainKeydown(ev) {
	if (!isShyShortcut(ev)) return;
	const input = ev.target;
	if (!input.matches?.(PLAIN_INPUTS)) return;

	ev.preventDefault();
	ev.stopPropagation();

	input.focus();
	// insertText keeps the undo history of the input
	if (!document.execCommand('insertText', false, SHY)) {
		input.setRangeText(SHY, input.selectionStart, input.selectionEnd, 'end');
		input.dispatchEvent(new Event('input', { bubbles: true }));
	}
}

// inputs can't style single characters, so a layer above the input repeats
// its text invisibly and only shows the markers
function initPlain(input) {
	if (input._mleShy) return;
	input._mleShy = true;

	let overlay = null;
	let inner = null;

	const update = () => {
		const value = input.value;
		if (!value.includes(SHY)) {
			if (overlay) overlay.hidden = true;
			return;
		}

		if (!overlay) {
			overlay = document.createElement('div');
			overlay.className = 'mle-shy-overlay';
			overlay.setAttribute('aria-hidden', 'true');
			inner = document.createElement('div');
			overlay.appendChild(inner);
			input.insertAdjacentElement('afterend', overlay);
		}
		overlay.hidden = false;

		const parent = overlay.offsetParent ?? input.parentElement;
		if (getComputedStyle(parent).position === 'static') {
			parent.style.position = 'relative';
		}

		copyStyles(input, overlay);
		overlay.style.top = input.offsetTop + 'px';
		overlay.style.left = input.offsetLeft + 'px';
		overlay.style.width = input.offsetWidth + 'px';
		overlay.style.height = input.offsetHeight + 'px';

		const isArea = input.tagName === 'TEXTAREA';
		inner.style.whiteSpace = isArea ? 'pre-wrap' : 'pre';
		// a textarea wraps inside its content box, minus the scrollbar
		inner.style.width = isArea ? input.clientWidth - padX(input) + 'px' : '';

		inner.replaceChildren(
			...value.split(SHY).flatMap((part, i) => {
				const nodes = [document.createTextNode(part)];
				if (i > 0) {
					const mark = document.createElement('span');
					mark.className = 'mle-shy-mark';
					mark.textContent = SHY;
					nodes.unshift(mark);
				}
				return nodes;
			}),
		);
		// a trailing newline in a textarea still takes a line
		if (isArea && value.endsWith('\n')) inner.append(' ');

		scroll();
	};

	const scroll = () => {
		if (!inner) return;
		inner.style.transform = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`;
	};

	input.addEventListener('input', update);
	input.addEventListener('change', update);
	input.addEventListener('focus', update);
	input.addEventListener('scroll', scroll);
	// the caret moving can scroll a single line input
	input.addEventListener('keyup', scroll);
	input.addEventListener('select', scroll);
	new ResizeObserver(update).observe(input);

	update();
}

const COPIED = [
	'fontFamily',
	'fontSize',
	'fontWeight',
	'fontStyle',
	'letterSpacing',
	'wordSpacing',
	'lineHeight',
	'textAlign',
	'textIndent',
	'textTransform',
	'paddingTop',
	'paddingRight',
	'paddingBottom',
	'paddingLeft',
	'borderTopWidth',
	'borderRightWidth',
	'borderBottomWidth',
	'borderLeftWidth',
	'boxSizing',
	'direction',
	'tabSize',
];

function copyStyles(from, to) {
	const style = getComputedStyle(from);
	for (const prop of COPIED) to.style[prop] = style[prop];
}

function padX(el) {
	const style = getComputedStyle(el);
	return parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
}
