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


	// interface shared by number[], Float32Array, and other typed arrays in JavaScript.
	interface NumberArray {
		length: number;
		[index: number]: number;
	}
	
	// A basic FFT operation scales the overall magnitude of elements by the
	// square root of the length of the array, √N. Performing a forward FFT and
	// then an inverse FFT results in the original array, but multiplied by N.
	// This helper function can be used to compensate for that. 
	export function scaleElementsByFactor(array: NumberArray, factor: number): void {
		for (let i: number = 0; i < array.length; i++) {
			array[i] *= factor;
		}
	}
	
	function isPowerOf2(n: number): boolean {
		return !!n && !(n & (n - 1));
	}
	
	function countBits(n: number): number {
		if (!isPowerOf2(n)) throw new Error("FFT array length must be a power of 2.");
		return Math.round(Math.log(n) / Math.log(2));
	}
	
	// Rearranges the elements of the array, swapping the element at an index
	// with an element at an index that is the bitwise reverse of the first
	// index in base 2. Useful for computing the FFT.
	function reverseIndexBits(array: NumberArray): void {
		const fullArrayLength: number = array.length;
		const bitCount: number = countBits(fullArrayLength);
		if (bitCount > 16) throw new Error("FFT array length must not be greater than 2^16.");
		const finalShift: number = 16 - bitCount;
		for (let i: number = 0; i < fullArrayLength; i++) {
			// Dear Javascript: Please support bit order reversal intrinsics. Thanks! :D
			let j: number;
			j = ((i & 0xaaaa) >> 1) | ((i & 0x5555) << 1);
			j = ((j & 0xcccc) >> 2) | ((j & 0x3333) << 2);
			j = ((j & 0xf0f0) >> 4) | ((j & 0x0f0f) << 4);
			j = ((j           >> 8) | ((j &   0xff) << 8)) >> finalShift;
			if (j > i) {
				let temp: number = array[i];
				array[i] = array[j];
				array[j] = temp;
			}
		}
	}

	// Computes the inverse Fourier transform from a specially formatted array of
	// scalar values. Elements 0 through N/2 are expected to be the real values of
	// the corresponding complex elements, representing cosine wave amplitudes in
	// ascending frequency, and elements N/2+1 through N-1 correspond to the
	// imaginary values, representing sine wave amplitudes in descending frequency.
	// Generates real-valued time-domain samples. Overwrites the input array.
	export function inverseRealFourierTransform(array: NumberArray): void {
		const fullArrayLength: number = array.length;
		const totalPasses: number = countBits(fullArrayLength);
		if (fullArrayLength < 4) throw new Error("FFT array length must be at least 4.");
	
		// Perform all but the last few passes in reverse.
		for (let pass: number = totalPasses - 1; pass >= 2; pass--) {
			const subStride: number = 1 << pass;
			const midSubStride: number = subStride >> 1;
			const stride: number = subStride << 1;
			const radiansIncrement: number = Math.PI * 2.0 / stride;
			const cosIncrement: number = Math.cos(radiansIncrement);
			const sinIncrement: number = Math.sin(radiansIncrement);
			const oscillatorMultiplier: number = 2.0 * cosIncrement;
			
			for (let startIndex: number = 0; startIndex < fullArrayLength; startIndex += stride) {
				const startIndexA: number = startIndex;
				const midIndexA: number = startIndexA + midSubStride;
				const startIndexB: number = startIndexA + subStride;
				const midIndexB: number = startIndexB + midSubStride;
				const stopIndex: number = startIndexB + subStride;
				const realStartA: number = array[startIndexA];
				const imagStartB: number = array[startIndexB];
				array[startIndexA] = realStartA + imagStartB;
				array[midIndexA] *= 2;
				array[startIndexB] = realStartA - imagStartB;
				array[midIndexB] *= 2;
				let c: number = cosIncrement;
				let s: number = -sinIncrement;
				let cPrev: number = 1.0;
				let sPrev: number = 0.0;
				for (let index: number = 1; index < midSubStride; index++) {
					const indexA0: number = startIndexA + index;
					const indexA1: number = startIndexB - index;
					const indexB0: number = startIndexB + index;
					const indexB1: number = stopIndex   - index;
					const real0: number = array[indexA0];
					const real1: number = array[indexA1];
					const imag0: number = array[indexB0];
					const imag1: number = array[indexB1];
					const tempA: number = real0 - real1;
					const tempB: number = imag0 + imag1;
					array[indexA0] = real0 + real1;
					array[indexA1] = imag1 - imag0;
					array[indexB0] = tempA * c - tempB * s;
					array[indexB1] = tempB * c + tempA * s;
					const cTemp: number = oscillatorMultiplier * c - cPrev;
					const sTemp: number = oscillatorMultiplier * s - sPrev;
					cPrev = c;
					sPrev = s;
					c = cTemp;
					s = sTemp;
				}
			}
		}

		// The final passes with strides 4 and 2, combined into one loop.
		for (let index: number = 0; index < fullArrayLength; index += 4) {
			const index1: number = index + 1;
			const index2: number = index + 2;
			const index3: number = index + 3;
			const real0: number = array[index ];
			const real1: number = array[index1] * 2;
			const imag2: number = array[index2];
			const imag3: number = array[index3] * 2;
			const tempA: number = real0 + imag2;
			const tempB: number = real0 - imag2;
			array[index ] = tempA + real1;
			array[index1] = tempA - real1;
			array[index2] = tempB + imag3;
			array[index3] = tempB - imag3;
		}
		
		reverseIndexBits(array);
	}
