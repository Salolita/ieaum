import { type Topic } from '../talent/catalog.js';
export declare function publishedTalentTopics(): Promise<Topic[]>;
export declare function addTalentTopic(input: Record<string, unknown>): Promise<void>;
export declare function talentAction(request: Request, action: string, input: Record<string, unknown>): Promise<Response>;
