-- ==============================================================================
-- 06_ANALYTICS_REPORTS.SQL
-- Dedicated to Admin Portal: Reports & Analytics Section
-- Real Aggregations, Analytics Views, and Query Performance Tracking
-- ==============================================================================

-- 1. Destination Inquiries & Hotel Distribution View
CREATE OR REPLACE VIEW public.view_destination_analytics AS
SELECT 
    destination,
    COUNT(id) AS total_hotels,
    COALESCE(SUM(queries_count), 0) AS total_queries,
    COALESCE(SUM(saves_count), 0) AS total_saves,
    ROUND(AVG(rating), 1) AS avg_rating
FROM public.hotels
WHERE status = 'Active'
GROUP BY destination
ORDER BY total_queries DESC, total_hotels DESC;

-- 2. Top Performing Family Hotels View (Queries, Saves, Reviews)
CREATE OR REPLACE VIEW public.view_top_performing_hotels AS
SELECT 
    id,
    name,
    destination,
    category,
    rating,
    review_count,
    queries_count,
    saves_count,
    image_url,
    status
FROM public.hotels
ORDER BY queries_count DESC, saves_count DESC, rating DESC
LIMIT 10;

-- 3. Daily Query Trends Aggregation Function
CREATE OR REPLACE FUNCTION public.get_query_trends_daily(days_back INT DEFAULT 30)
RETURNS TABLE (
    query_date DATE,
    total_queries BIGINT
) 
LANGUAGE sql
SECURITY INVOKER
AS $$
    SELECT 
        d::date AS query_date,
        COUNT(sq.id) AS total_queries
    FROM generate_series(
        CURRENT_DATE - (days_back - 1),
        CURRENT_DATE,
        '1 day'::interval
    ) d
    LEFT JOIN public.search_queries sq 
        ON DATE(sq.created_at) = d::date
    GROUP BY d::date
    ORDER BY query_date ASC;
$$;

-- Grant permissions to authenticated and service_role
GRANT SELECT ON public.view_destination_analytics TO authenticated, service_role;
GRANT SELECT ON public.view_top_performing_hotels TO authenticated, service_role;
