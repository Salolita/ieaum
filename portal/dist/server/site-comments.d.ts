export declare function readSiteComments(request: Request): Promise<Response>;
export declare function changeSiteComments(request: Request, body: Record<string, unknown>): Promise<Response>;
export declare function moderateComment(admin: string, body: Record<string, unknown>): Promise<Response>;
