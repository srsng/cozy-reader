/** 将应用缩放值写入根元素字号；DOM 副作用只归 runtime 层。 */
export function setDomZoom(value: number): void {
    if (typeof document === 'undefined') return;
    document.documentElement.style.fontSize = `${value}rem`;
}
