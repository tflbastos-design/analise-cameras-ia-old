CREATE TABLE public.productivity_rate_limits (
  bucket text NOT NULL,
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, window_start)
);
GRANT ALL ON public.productivity_rate_limits TO service_role;
REVOKE ALL ON public.productivity_rate_limits FROM PUBLIC, anon, authenticated;
ALTER TABLE public.productivity_rate_limits ENABLE ROW LEVEL SECURITY;
CREATE INDEX productivity_rate_limits_window_start_idx ON public.productivity_rate_limits (window_start);

CREATE FUNCTION public.productivity_rate_limit_hit(
  _bucket text,
  _limit integer,
  _window_seconds integer
) RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_window_start timestamptz;
  v_count integer;
BEGIN
  IF _limit <= 0 OR _window_seconds <= 0 THEN
    RAISE EXCEPTION 'Rate limit and window must be positive';
  END IF;

  v_window_start := to_timestamp(
    floor(extract(epoch FROM now()) / _window_seconds) * _window_seconds
  );

  INSERT INTO public.productivity_rate_limits (bucket, window_start, count)
  VALUES (_bucket, v_window_start, 1)
  ON CONFLICT (bucket, window_start)
  DO UPDATE SET count = public.productivity_rate_limits.count + 1
  RETURNING count INTO v_count;

  IF random() < 0.01 THEN
    DELETE FROM public.productivity_rate_limits
    WHERE window_start < now() - interval '1 hour';
  END IF;

  RETURN v_count <= _limit;
END;
$$;

REVOKE ALL ON FUNCTION public.productivity_rate_limit_hit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.productivity_rate_limit_hit(text, integer, integer) TO service_role;