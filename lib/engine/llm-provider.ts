import { ParsedTripIntent, RecommendedHotel, UserFamilyContext, ChatHistoryMessage } from './types';

export interface LLMProvider {
  name: string;
  parseIntent(userMessage: string, familyContext?: UserFamilyContext): Promise<ParsedTripIntent>;
  synthesizeResponse(
    userMessage: string,
    intent: ParsedTripIntent,
    hotels: RecommendedHotel[],
    history?: ChatHistoryMessage[]
  ): Promise<string>;
}
