import { queryOptions } from '@tanstack/react-query';
import { getProductivity } from './data.functions';
export const productivityQuery = (from:string,to:string) => queryOptions({queryKey:['productivity',from,to],queryFn:()=>getProductivity({data:{from,to}}),staleTime:10000,refetchInterval:15000});
