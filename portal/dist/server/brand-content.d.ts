import { type Profile } from './portal-store.js';
export declare const brandCmsEnabled: () => boolean;
type Catalog = Record<string, string>;
type Asset = {
    id: string;
    filename: string;
    type: string;
    bytes: string;
};
export declare function brandCatalog(includeLegacyItems?: boolean): Promise<Catalog>;
export declare function brandCmsAction(action: string, body: Record<string, unknown>, profile: Profile, manage: boolean): Promise<Pick<Asset, "id" | "type"> | {
    revision: string;
    content: Record<string, unknown> | null;
} | {
    content?: undefined;
    revision: string;
}>;
export {};
