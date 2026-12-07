/*
Copyright (C) 2018 John Nesky

Permission is hereby granted, free of charge, to any person obtaining a copy of 
this software and associated documentation files (the "Software"), to deal in 
the Software without restriction, including without limitation the rights to 
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies 
of the Software, and to permit persons to whom the Software is furnished to do 
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all 
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR 
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, 
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE 
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER 
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, 
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE 
SOFTWARE.
*/


	export interface Prompt {
		container: HTMLElement;
		cleanUp: ()=>void;
		/** How a backdrop click closes the prompt; the default is history undo, like its close button. */
		dismiss?: ()=>void;
	}

	/**
	 * Enter submits from anywhere in a prompt except a button.
	 * Capture phase, because NumberBox keeps its keydown events to itself.
	 */
	export function submitOnEnter(container: HTMLElement, submit: () => void): () => void {
		const onKey = (event: KeyboardEvent): void => {
			if (event.key !== "Enter" || event.repeat || event.isComposing || event.target instanceof HTMLButtonElement) return;
			event.preventDefault();
			event.stopPropagation();
			const target = event.target;
			// Blurring commits a half-typed number box before the prompt reads it.
			if (target instanceof HTMLInputElement) {target.blur(); target.focus({preventScroll: true});}
			submit();
		};
		container.addEventListener("keydown", onKey, true);
		return () => container.removeEventListener("keydown", onKey, true);
	}

