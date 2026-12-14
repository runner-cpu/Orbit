/** 普通站点按相对路径读取文件。单文件演示版在构建时将同一组资源嵌入 HTML。 */
const embedded: Record<string, string> | null = import.meta.env.MODE === 'portable'
  ? JSON.parse(document.getElementById('orbit-assets')!.textContent!)
  : null;

export function resourceUrl(path: string): string {
  if (!embedded) return import.meta.env.BASE_URL + path;
  if (!embedded[path]) throw new Error(`单文件版缺少资源 ${path}`);
  return embedded[path];
}
