namespace Basarsoft.Api.Models
{
    /// <summary>
    /// Sade cevap zarfı: Success + Message + Data
    /// </summary>
    public class ResourceResponse<T>
    {
        public bool Success { get; set; }
        public string? Message { get; set; }
        public T? Data { get; set; }

        // Success
        public static ResourceResponse<T> Ok(T data, string? message = null) =>
            new ResourceResponse<T> { Success = true, Data = data, Message = message };

        public static ResourceResponse<T> Created(T data, string? message = null) =>
            new ResourceResponse<T> { Success = true, Data = data, Message = message ?? "Created successfully." };

        // Fail
        public static ResourceResponse<T> Fail(string message) =>
            new ResourceResponse<T> { Success = false, Message = message, Data = default };
    }

    // Generic olmayan pratik tip
    public sealed class ResourceResponse : ResourceResponse<object?>
    {
        public static ResourceResponse Ok(string? message = null) =>
            new ResourceResponse { Success = true, Data = null, Message = message };

        public static ResourceResponse Fail(string message) =>
            new ResourceResponse { Success = false, Data = null, Message = message };
    }
}