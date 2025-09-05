using System;

namespace Basarsoft.Api.Models
{
    [Obsolete("Use ResourceResponse<T> instead of ApiResponse<T>.")]
    public class ApiResponse<T> : ResourceResponse<T>
    {
        public static ApiResponse<T> SuccessResponse(T data, string message) =>
            new ApiResponse<T> { Success = true, Message = message, Data = data };

        public static ApiResponse<T> FailResponse(string message) =>
            new ApiResponse<T> { Success = false, Message = message, Data = default };

        public static ApiResponse<T> FailResponse(T data, string message) =>
            new ApiResponse<T> { Success = false, Message = message, Data = data };
    }
}