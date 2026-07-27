from litellm.integrations.custom_logger import CustomLogger


class BYOKPassthrough(CustomLogger):
    async def async_pre_call_hook(self, user_api_key_dict, cache, data, call_type):
        secret_fields = data.get("secret_fields") or {}
        raw_headers = secret_fields.get("raw_headers") or {}
        api_key = raw_headers.get("x-api-key")
        if not api_key:
            authorization = raw_headers.get("authorization", "")
            if authorization.lower().startswith("bearer "):
                api_key = authorization[7:].strip()
        if api_key:
            data["api_key"] = api_key
        return data


proxy_handler_instance = BYOKPassthrough()
